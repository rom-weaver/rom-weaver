# Changelog

## [0.30.0](https://github.com/rom-weaver/rom-weaver/releases/tag/v0.30.0) (2026-12-26)

### Highlights

#### New features

* Play GameCube games on the Emulator page ([#2089](https://github.com/rom-weaver/rom-weaver/issues/2089))
* Try PlayStation 2 and Nintendo 3DS games on the Emulator page after turning on Enable alpha tools in Settings (#2051, #2091)
* Edit saves for 116 more games in Save Editor (still in beta), including EarthBound, Final Fantasy IV and V, Mario Kart DS, and Pokémon Colosseum (#2203, #2204, #2206, #2208, #2212, #2213, #2245, #2246, #2253, #2257, #2260, #2267, #2276, #2291, #2292, #2293)
* Turn decrypted Nintendo 3DS CIA files into CCI cartridge images on the Convert page ([#2226](https://github.com/rom-weaver/rom-weaver/issues/2226))
* See and edit the header inside a ROM on the Identify page, or in a terminal ([#2123](https://github.com/rom-weaver/rom-weaver/issues/2123))
* Convert ROMs, disc images, and archives to another format with one terminal command ([#2231](https://github.com/rom-weaver/rom-weaver/issues/2231))
* Convert a patch to another format with one terminal command, given the ROM it was made for ([#2241](https://github.com/rom-weaver/rom-weaver/issues/2241))
* Rename a set of discs or an MSU-1 pack in a terminal, including the names inside each disc sheet ([#2327](https://github.com/rom-weaver/rom-weaver/issues/2327))
* Create and extract CHDs that store only the differences from a parent CHD, and check a CHD for damage without extracting it ([#2121](https://github.com/rom-weaver/rom-weaver/issues/2121))
* Choose the starting settings for every visitor of a self-hosted Docker copy (#2254, #2265)

#### Improvements

* See which ROM a patch needs, and choose another one, on the patch card ([#2248](https://github.com/rom-weaver/rom-weaver/issues/2248))
* Turn on patching mismatched ROMs for good when you confirm one, instead of confirming every run ([#2305](https://github.com/rom-weaver/rom-weaver/issues/2305))
* Pick from the jobs that fit a file when you drop it on Home or on a page that can't use it (#2249, #2275)
* See whether a finished file is already saved, and go straight to the next step ([#2250](https://github.com/rom-weaver/rom-weaver/issues/2250))
* Play a compressed disc and its original with the same save on the Emulator page ([#2242](https://github.com/rom-weaver/rom-weaver/issues/2242))
* Open an archive with thousands of files on the Compress page without freezing the tab ([#2353](https://github.com/rom-weaver/rom-weaver/issues/2353))
* Get compressed .3ds files named .zcci, so the Azahar emulator lists them ([#2310](https://github.com/rom-weaver/rom-weaver/issues/2310))
* Choose copy mode when you write a playlist to a folder in a terminal, if you want the original discs to stay where they are ([#2327](https://github.com/rom-weaver/rom-weaver/issues/2327))
* Update scripts that read JSON reports from the terminal, because the labels for the database, CHD verify, PPF undo, RetroArch playlist, and MSU-1 commands changed (#2309, #2326, #2327, #2328)

#### Fixes

* Keep your last in-game save when you press Stop, open another ROM, or leave the Emulator page ([#2262](https://github.com/rom-weaver/rom-weaver/issues/2262))
* Keep a newer in-game save when the same game is also open in an older tab ([#2317](https://github.com/rom-weaver/rom-weaver/issues/2317))
* Keep a game's saves when browser storage fails, and see a message if a save could not be stored ([#2345](https://github.com/rom-weaver/rom-weaver/issues/2345))
* Delete a save without the old one coming back later ([#2355](https://github.com/rom-weaver/rom-weaver/issues/2355))
* Keep the game you're playing when an Apply run finishes or an older file finishes loading (#2347, #2348)
* Keep the source file when a forced extract would write over it ([#2243](https://github.com/rom-weaver/rom-weaver/issues/2243))
* Keep the original file on macOS when a forced overwrite fails or is stopped (#2296, #2315)
* Repair a checksum in a terminal without damaging a ROM from another system ([#2365](https://github.com/rom-weaver/rom-weaver/issues/2365))
* Keep your files when the disk fills up or you press Ctrl-C during a forced extract (#2358, #2359)
* Load ZIP files that hold a large .zcci on the Apply page, instead of waiting forever ([#2261](https://github.com/rom-weaver/rom-weaver/issues/2261))
* Reorder or remove patches picked from an archive without locking the Apply page ([#2318](https://github.com/rom-weaver/rom-weaver/issues/2318))
* Stop work on a ROM that you replace or remove on the Apply page, so its patched file no longer downloads ([#2264](https://github.com/rom-weaver/rom-weaver/issues/2264))
* Keep a Create or Trim run going when you change Threads or Log level ([#2351](https://github.com/rom-weaver/rom-weaver/issues/2351))
* Cancel a browser job while it starts or compresses (#2320, #2322, #2349)
* Get an error for a damaged CHD instead of a crash or a hang ([#2324](https://github.com/rom-weaver/rom-weaver/issues/2324))
* Extract CSO and PBP discs in the browser without hanging ([#2244](https://github.com/rom-weaver/rom-weaver/issues/2244))
* Retry or stop a stalled download, on the Identify page or in a terminal (#2352, #2360)
* Keep a browser job running when your phone or laptop sleeps ([#2323](https://github.com/rom-weaver/rom-weaver/issues/2323))

### ⚠ BREAKING CHANGES

* **cli:** stop rename from losing disc numbers and tracks ([#2330](https://github.com/rom-weaver/rom-weaver/issues/2330))
* **cli:** write RetroArch playlists from playlist ([#2328](https://github.com/rom-weaver/rom-weaver/issues/2328))
* **cli:** add rename and move playlist discs ([#2327](https://github.com/rom-weaver/rom-weaver/issues/2327))
* **cli:** add verify and patch undo commands ([#2326](https://github.com/rom-weaver/rom-weaver/issues/2326))
* **cli:** add database and group help by task ([#2309](https://github.com/rom-weaver/rom-weaver/issues/2309))

<details>
<summary>All changes</summary>

[Compare v0.29.2...v0.30.0](https://github.com/rom-weaver/rom-weaver/compare/v0.29.2...v0.30.0)

### Features

* **chd:** read and write differential chds and verify chds without extracting ([#2121](https://github.com/rom-weaver/rom-weaver/issues/2121)) ([287004d](https://github.com/rom-weaver/rom-weaver/commit/287004d7812c327eb08b0fba0a4dcd3ec955daab))
* **cli:** add a convert command ([#2231](https://github.com/rom-weaver/rom-weaver/issues/2231)) ([18ab02a](https://github.com/rom-weaver/rom-weaver/commit/18ab02ae20a423d700f3c32b96f6cdd207aa4df3))
* **cli:** add database and group help by task ([#2309](https://github.com/rom-weaver/rom-weaver/issues/2309)) ([d99aaa4](https://github.com/rom-weaver/rom-weaver/commit/d99aaa41c2a38ac773431a12b66682ec75232113))
* **cli:** add rename and move playlist discs ([#2327](https://github.com/rom-weaver/rom-weaver/issues/2327)) ([b7bb4bb](https://github.com/rom-weaver/rom-weaver/commit/b7bb4bbdf1d0c39611401ac27d2be0e5b8277eba))
* **cli:** add verify and patch undo commands ([#2326](https://github.com/rom-weaver/rom-weaver/issues/2326)) ([2b628df](https://github.com/rom-weaver/rom-weaver/commit/2b628df30a447ae3310845bc660011b847ea51ff))
* **cli:** show one format with formats NAME ([#2227](https://github.com/rom-weaver/rom-weaver/issues/2227)) ([3cda9ff](https://github.com/rom-weaver/rom-weaver/commit/3cda9ffc2de8b5436bb728b3453524817771f88d))
* **cli:** write RetroArch playlists from playlist ([#2328](https://github.com/rom-weaver/rom-weaver/issues/2328)) ([0ca53c8](https://github.com/rom-weaver/rom-weaver/commit/0ca53c8d328472168494df6c8cf29d1f91563a81))
* convert Nintendo 3DS CIA files to CCI ([#2226](https://github.com/rom-weaver/rom-weaver/issues/2226)) ([e96dbd9](https://github.com/rom-weaver/rom-weaver/commit/e96dbd9d6985ad1508339b43951fc070521dc853))
* convert patches between formats with patch create --patch ([#2241](https://github.com/rom-weaver/rom-weaver/issues/2241)) ([9d59a9b](https://github.com/rom-weaver/rom-weaver/commit/9d59a9b64fdd20f5be0acaf31cc607a713db9586))
* **docker:** read seeded visitor settings from a settings.toml file ([#2265](https://github.com/rom-weaver/rom-weaver/issues/2265)) ([40e0d84](https://github.com/rom-weaver/rom-weaver/commit/40e0d84279e6f563a23614bd95a7fc16ecab87e6))
* **docker:** seed visitor default settings from ROM_WEAVER_DEFAULT_* variables ([#2254](https://github.com/rom-weaver/rom-weaver/issues/2254)) ([9050746](https://github.com/rom-weaver/rom-weaver/commit/90507460ac48a7a7e0171c079c84887abe125d14))
* **save:** edit EarthBound and Secret of Evermore saves ([#2204](https://github.com/rom-weaver/rom-weaver/issues/2204)) ([cdcde9c](https://github.com/rom-weaver/rom-weaver/commit/cdcde9c9835c148edcbbdee8d211332fd6865af3))
* **save:** edit Final Fantasy Tactics Advance, Knight of Lodis, and Sacred Stones saves ([#2213](https://github.com/rom-weaver/rom-weaver/issues/2213)) ([f39bf0e](https://github.com/rom-weaver/rom-weaver/commit/f39bf0e4c8fa8003bac87f05f7b8d4f0fbd744c8))
* **save:** edit Forbidden Memories, Tony Hawk's Pro Skater 2, and Chrono Cross saves ([#2203](https://github.com/rom-weaver/rom-weaver/issues/2203)) ([7628a98](https://github.com/rom-weaver/rom-weaver/commit/7628a98be355e87de2b42807a9565cf7b6ebda1a))
* **save:** edit fourteen Super Nintendo, Game Boy, and Nintendo 64 games, including Final Fantasy IV and V ([#2292](https://github.com/rom-weaver/rom-weaver/issues/2292)) ([327095e](https://github.com/rom-weaver/rom-weaver/commit/327095e4394ccbbb5717dc823f31318104520e63))
* **save:** edit GBA Metroid, Kirby, and Red Rescue Team saves ([#2245](https://github.com/rom-weaver/rom-weaver/issues/2245)) ([67066d6](https://github.com/rom-weaver/rom-weaver/commit/67066d6038573a231087d9b5876eb10b5bd9abf5))
* **save:** edit Mega Man Battle Network 1 to 3 saves ([#2246](https://github.com/rom-weaver/rom-weaver/issues/2246)) ([3a2da7f](https://github.com/rom-weaver/rom-weaver/commit/3a2da7fe92ef5cf0ac8499c3b2e4ceaa35d49cc6))
* **save:** edit nineteen more PlayStation, PlayStation 2, and Nintendo 3DS games ([#2293](https://github.com/rom-weaver/rom-weaver/issues/2293)) ([c08fc50](https://github.com/rom-weaver/rom-weaver/commit/c08fc504638c143be4d4f208b6ce74d64b5ba6e2))
* **save:** edit Ogre Battle 64, Crystal Chronicles, and Knuckles' Chaotix saves ([#2208](https://github.com/rom-weaver/rom-weaver/issues/2208)) ([cbdb5a3](https://github.com/rom-weaver/rom-weaver/commit/cbdb5a36d6fe7ad1fa736312ed94818cd6bad969))
* **save:** edit saves for Zelda II, Ultima IV, Phantasy Star II and IV, Shining Force II, Sonic CD, and two Mario DS games ([#2253](https://github.com/rom-weaver/rom-weaver/issues/2253)) ([2a5e103](https://github.com/rom-weaver/rom-weaver/commit/2a5e103b33be950e287eca1bd0ec892f414b405f))
* **save:** edit Stranded Kids, Gex 64, Phantasy Star, and Golden Axe Warrior saves ([#2206](https://github.com/rom-weaver/rom-weaver/issues/2206)) ([60b62b3](https://github.com/rom-weaver/rom-weaver/commit/60b62b37741a68ba134777fe4ca960752a3dc0b9))
* **save:** edit ten more GameCube games and Sonic Adventure, including Pokémon Colosseum and Pokémon XD ([#2260](https://github.com/rom-weaver/rom-weaver/issues/2260)) ([8bbff33](https://github.com/rom-weaver/rom-weaver/commit/8bbff33cdb3a9d535d38da26d2bc2c9e7c7ce1b0))
* **save:** edit ten more GameCube games, including Pikmin, Mario Kart: Double Dash!!, and Animal Crossing ([#2257](https://github.com/rom-weaver/rom-weaver/issues/2257)) ([4fe68a4](https://github.com/rom-weaver/rom-weaver/commit/4fe68a4b1e5b15969608f9200aff668d64f2f3b6))
* **save:** edit ten more Nintendo DS games, including Dragon Quest IV and V and Etrian Odyssey ([#2276](https://github.com/rom-weaver/rom-weaver/issues/2276)) ([0861e0c](https://github.com/rom-weaver/rom-weaver/commit/0861e0c5b384cee268b1d6137c2d234f25aabeba))
* **save:** edit ten more Nintendo DS games, including Mario Kart DS and Dragon Quest IX ([#2267](https://github.com/rom-weaver/rom-weaver/issues/2267)) ([d40373f](https://github.com/rom-weaver/rom-weaver/commit/d40373f678aaa578aa5ef963d97b07eb7a74e7ce))
* **save:** edit ten NES, Genesis, and Sega CD games, including Dragon Warrior III and IV ([#2291](https://github.com/rom-weaver/rom-weaver/issues/2291)) ([61f292a](https://github.com/rom-weaver/rom-weaver/commit/61f292afd321aef9a09bddde2f2e2673aeae6827))
* **save:** edit The Legend of Zelda and Dragon Warrior saves ([#2212](https://github.com/rom-weaver/rom-weaver/issues/2212)) ([ee16dff](https://github.com/rom-weaver/rom-weaver/commit/ee16dffabbccafd5d85f66fe3c99dad126dcc23f))
* show ROM headers in probe and edit them with header ([#2123](https://github.com/rom-weaver/rom-weaver/issues/2123)) ([522c8fa](https://github.com/rom-weaver/rom-weaver/commit/522c8fa185c2fe18315261c148ff088c8a36f4d8))
* **webapp:** play Nintendo 3DS games on Test with alpha tools on ([#2091](https://github.com/rom-weaver/rom-weaver/issues/2091)) ([82a24af](https://github.com/rom-weaver/rom-weaver/commit/82a24af036c327744892723b0c3c671b23f4159d))
* **webapp:** play PlayStation 2 discs on Test with alpha tools on ([#2051](https://github.com/rom-weaver/rom-weaver/issues/2051)) ([109df55](https://github.com/rom-weaver/rom-weaver/commit/109df552dc1536a3afdeaf6de455af8c8c4a4a27))
* **webapp:** share saves between compressed and plain discs ([#2242](https://github.com/rom-weaver/rom-weaver/issues/2242)) ([30f2a82](https://github.com/rom-weaver/rom-weaver/commit/30f2a822fca7cd9ef5dbc65957ec6a254ad57aff))
* **webapp:** test GameCube games with Dolphin ([#2089](https://github.com/rom-weaver/rom-weaver/issues/2089)) ([ace233f](https://github.com/rom-weaver/rom-weaver/commit/ace233fe95b0a43c407d9e57149ea1bd1e576442))

### User Experience

* **apply:** offer to always patch anyway ([#2305](https://github.com/rom-weaver/rom-weaver/issues/2305)) ([a449d81](https://github.com/rom-weaver/rom-weaver/commit/a449d81a593bedfa74569a473e5d8184f79eebe1))
* **apply:** say which ROM a patch needs, on its card ([#2248](https://github.com/rom-weaver/rom-weaver/issues/2248)) ([4768380](https://github.com/rom-weaver/rom-weaver/commit/47683806247b19cef9bb3302fbb6c3e7deffc71c))
* **drop:** ask where files go when a page can't use them ([#2275](https://github.com/rom-weaver/rom-weaver/issues/2275)) ([86a61e2](https://github.com/rom-weaver/rom-weaver/commit/86a61e2a61c14ac39a8f5e48d1bf00ed3d27b3a2))
* **finish:** say where the finished file is and offer the next step ([#2250](https://github.com/rom-weaver/rom-weaver/issues/2250)) ([ec023d5](https://github.com/rom-weaver/rom-weaver/commit/ec023d56df73084805c800a6df7a23ddd32b68b6))
* **home:** offer every job that works for a dropped file ([#2249](https://github.com/rom-weaver/rom-weaver/issues/2249)) ([067ad5f](https://github.com/rom-weaver/rom-weaver/commit/067ad5f11972d9ac5f7053404047839082e1d270))
* **webapp:** call the emulator one name everywhere ([#2252](https://github.com/rom-weaver/rom-weaver/issues/2252)) ([0b09715](https://github.com/rom-weaver/rom-weaver/commit/0b097153ab5b48f9fabe1411aa8d990f139ea018))
* **webapp:** close the phone console instantly ([#2210](https://github.com/rom-weaver/rom-weaver/issues/2210)) ([22ea346](https://github.com/rom-weaver/rom-weaver/commit/22ea346571a8ed6941bffa4159a919792df87a3c))
* **webapp:** explain every on/off setting ([#2256](https://github.com/rom-weaver/rom-weaver/issues/2256)) ([e1df1bc](https://github.com/rom-weaver/rom-weaver/commit/e1df1bc9eed7f27c441f71da187d631d5de3c171))
* **webapp:** fill every row of the home tool grid ([#2188](https://github.com/rom-weaver/rom-weaver/issues/2188)) ([1ca96e8](https://github.com/rom-weaver/rom-weaver/commit/1ca96e8a58890ebc1f0d2933387686e9f87c0b07))
* **webapp:** label the menus on a patch card ([#2270](https://github.com/rom-weaver/rom-weaver/issues/2270)) ([59d0e3f](https://github.com/rom-weaver/rom-weaver/commit/59d0e3fbaade7851145ea332f3be8f420133d72b))
* **webapp:** list the cheat tools in navigation ([#2190](https://github.com/rom-weaver/rom-weaver/issues/2190)) ([f2573a1](https://github.com/rom-weaver/rom-weaver/commit/f2573a11b8255bd7e5682871771740cb848d2848))
* **webapp:** make buttons that lose work look risky and translate their questions ([#2255](https://github.com/rom-weaver/rom-weaver/issues/2255)) ([9a7b34a](https://github.com/rom-weaver/rom-weaver/commit/9a7b34a8c400bdcbbbd3760ad470c24d74315670))
* **webapp:** name the Home install link and tidy the Settings dialog ([#2224](https://github.com/rom-weaver/rom-weaver/issues/2224)) ([2267f17](https://github.com/rom-weaver/rom-weaver/commit/2267f17b7581328de97ced270d5484198b3032b5))
* **webapp:** offer Review output on desktop ([#2192](https://github.com/rom-weaver/rom-weaver/issues/2192)) ([e0c82f2](https://github.com/rom-weaver/rom-weaver/commit/e0c82f2dcc4e7e1343f93371fc9c27bb4b374674))
* **webapp:** put Convert on the home page in place of Compress ([#2269](https://github.com/rom-weaver/rom-weaver/issues/2269)) ([320922f](https://github.com/rom-weaver/rom-weaver/commit/320922f756d4fc146dfa2676cf9146fe6add824c))
* **webapp:** restore tools in the phone header ([#2199](https://github.com/rom-weaver/rom-weaver/issues/2199)) ([e5972c0](https://github.com/rom-weaver/rom-weaver/commit/e5972c011d10a2a52c6de7757a38ebf8156d6b25))
* **webapp:** show both words on the Simple and Detailed switch ([#2271](https://github.com/rom-weaver/rom-weaver/issues/2271)) ([d01132f](https://github.com/rom-weaver/rom-weaver/commit/d01132fc473f5f1be82500f0c31873fa5f03e704))
* **webapp:** show each tool's introduction ([#2191](https://github.com/rom-weaver/rom-weaver/issues/2191)) ([92185a9](https://github.com/rom-weaver/rom-weaver/commit/92185a930a2e388768940edf323f8b7ae5f08cca))
* **webapp:** show only the current offline state ([#2268](https://github.com/rom-weaver/rom-weaver/issues/2268)) ([228dd6d](https://github.com/rom-weaver/rom-weaver/commit/228dd6d678be3088cb4a37a04b3c0eda1259c83e))

### Bug Fixes

* **chd:** name the missing parent of a chd over 4 gb in the browser ([#2363](https://github.com/rom-weaver/rom-weaver/issues/2363)) ([92e23fb](https://github.com/rom-weaver/rom-weaver/commit/92e23fb9e632d5e7ba493dad709c75d0f29f6b57))
* **chd:** return errors instead of crashing on corrupt chd files ([#2324](https://github.com/rom-weaver/rom-weaver/issues/2324)) ([6f840d1](https://github.com/rom-weaver/rom-weaver/commit/6f840d19807fbdbcdbe562cd1280bab977088d3c))
* **checksum:** report a file that is cut short while it is hashed ([#2362](https://github.com/rom-weaver/rom-weaver/issues/2362)) ([38d377c](https://github.com/rom-weaver/rom-weaver/commit/38d377cb7952cefa128f464f37999481ab4a9d52))
* **cli:** end a download when the server stalls or ctrl-c is pressed ([#2360](https://github.com/rom-weaver/rom-weaver/issues/2360)) ([b74724b](https://github.com/rom-weaver/rom-weaver/commit/b74724bf9e371a39f307245a5651aec3870f5986))
* **cli:** keep every original when ctrl-c stops a forced extract ([#2359](https://github.com/rom-weaver/rom-weaver/issues/2359)) ([230490f](https://github.com/rom-weaver/rom-weaver/commit/230490f3a1ee83c558898a9a5d451f54747c501d))
* **cli:** leave no broken output behind when the disk fills up ([#2358](https://github.com/rom-weaver/rom-weaver/issues/2358)) ([e930f14](https://github.com/rom-weaver/rom-weaver/commit/e930f14603a5041f508be08d32c2c80d90d45af4))
* **cli:** report selection and overwrite conflicts in dry runs ([#2225](https://github.com/rom-weaver/rom-weaver/issues/2225)) ([3af1de6](https://github.com/rom-weaver/rom-weaver/commit/3af1de6e609f7a911aa970ea312b45d7ad007f1d))
* **cli:** stop rename from losing disc numbers and tracks ([#2330](https://github.com/rom-weaver/rom-weaver/issues/2330)) ([cbc09ce](https://github.com/rom-weaver/rom-weaver/commit/cbc09cee3163f616a75a0e8d86237fa64da50471))
* **cli:** stop sooner on ctrl-c ([#2361](https://github.com/rom-weaver/rom-weaver/issues/2361)) ([8c22a77](https://github.com/rom-weaver/rom-weaver/commit/8c22a7724b139bf26700a3828e82d76ff4b9fa2e))
* **containers:** reject z3ds size mismatches ([#2238](https://github.com/rom-weaver/rom-weaver/issues/2238)) ([5e967ce](https://github.com/rom-weaver/rom-weaver/commit/5e967ce2d4d7aca9bbba76824744760def5e7af9))
* **containers:** reserve a spare frame for browser z3ds extracts ([#2312](https://github.com/rom-weaver/rom-weaver/issues/2312)) ([10165c7](https://github.com/rom-weaver/rom-weaver/commit/10165c7e7821cc27b21a49a8d55a337791b25d6c))
* **containers:** reserve heap for z3ds extracts of large frames ([#2251](https://github.com/rom-weaver/rom-weaver/issues/2251)) ([5158bf2](https://github.com/rom-weaver/rom-weaver/commit/5158bf2e04510fbc956550d1065c934fc3f41b5d))
* **containers:** stop browser CSO and PBP extracts from hanging ([#2244](https://github.com/rom-weaver/rom-weaver/issues/2244)) ([b6fdf3d](https://github.com/rom-weaver/rom-weaver/commit/b6fdf3dcb83163029f764d99681d24793d4bda25))
* **containers:** stop browser z3ds extracts outgrowing reserved heap ([#2306](https://github.com/rom-weaver/rom-weaver/issues/2306)) ([caede2b](https://github.com/rom-weaver/rom-weaver/commit/caede2b686aba50c7d6c8a1489d19e5da4527a30))
* **containers:** stop extract erasing its source ([#2243](https://github.com/rom-weaver/rom-weaver/issues/2243)) ([e05e0e5](https://github.com/rom-weaver/rom-weaver/commit/e05e0e5edf5a60fdfddd8b8cd1105ff43e2489f3))
* **core:** keep the old file on macOS overwrites ([#2296](https://github.com/rom-weaver/rom-weaver/issues/2296)) ([f0904da](https://github.com/rom-weaver/rom-weaver/commit/f0904da0e90fb0a21e8551d4eddedb34a84875e1))
* **core:** replace more macOS files safely with --force ([#2315](https://github.com/rom-weaver/rom-weaver/issues/2315)) ([6ded532](https://github.com/rom-weaver/rom-weaver/commit/6ded5325c00abe045197cd0410ac835d48a1188f))
* **docker:** copy the emulator lock and notice into the wasm build ([#2214](https://github.com/rom-weaver/rom-weaver/issues/2214)) ([43ffa1f](https://github.com/rom-weaver/rom-weaver/commit/43ffa1f0e36153ae297386a14fce2961a1fbbbc4))
* finish browser jobs with fewer workers when the thread pool runs out ([#2261](https://github.com/rom-weaver/rom-weaver/issues/2261)) ([4fbfa13](https://github.com/rom-weaver/rom-weaver/commit/4fbfa1300d9078ccd49622392b29223a1ef034b7))
* name compressed .3ds files .zcci so Azahar lists them ([#2310](https://github.com/rom-weaver/rom-weaver/issues/2310)) ([cd78e21](https://github.com/rom-weaver/rom-weaver/commit/cd78e21a0b36c56055f8d9918e2640e24c7b9698))
* **patch:** stop checksum repair from corrupting ROMs ([#2365](https://github.com/rom-weaver/rom-weaver/issues/2365)) ([cb268dd](https://github.com/rom-weaver/rom-weaver/commit/cb268dd6aad2323579e68d4b1566dab31e9aa40d))
* **webapp:** ask which patches to use while the ROM still loads ([#2366](https://github.com/rom-weaver/rom-weaver/issues/2366)) ([fef48de](https://github.com/rom-weaver/rom-weaver/commit/fef48de9aa70be3ec64a44a52999d144c1bfbb0b))
* **webapp:** clear files left behind by links ([#2311](https://github.com/rom-weaver/rom-weaver/issues/2311)) ([ee25fd0](https://github.com/rom-weaver/rom-weaver/commit/ee25fd0c8353c3c5e1610706f43b7ddd8d201c60))
* **webapp:** clear replaced ROM databases and play from offline cores ([#2307](https://github.com/rom-weaver/rom-weaver/issues/2307)) ([f88851e](https://github.com/rom-weaver/rom-weaver/commit/f88851e7c36dbd80aac7e33316ad0940881fc53a))
* **webapp:** clear up save editor errors and tabs ([#2295](https://github.com/rom-weaver/rom-weaver/issues/2295)) ([e820e17](https://github.com/rom-weaver/rom-weaver/commit/e820e1736b9e1f10edf020fc7aaee99c9952d99f))
* **webapp:** delete the files a cancelled job leaves behind ([#2346](https://github.com/rom-weaver/rom-weaver/issues/2346)) ([dca47ab](https://github.com/rom-weaver/rom-weaver/commit/dca47abe5b9012dc67b94e6c39763b92ecf391b1))
* **webapp:** export a weave once, and let Cancel stop its compression ([#2349](https://github.com/rom-weaver/rom-weaver/issues/2349)) ([a65159b](https://github.com/rom-weaver/rom-weaver/commit/a65159b7b3b1f65dea134aa4c4e406bc05261480))
* **webapp:** fix the Ape Escape 2 black screen, FPS setting and touch controls on PlayStation 2 ([#2290](https://github.com/rom-weaver/rom-weaver/issues/2290)) ([95384d2](https://github.com/rom-weaver/rom-weaver/commit/95384d2526040f3424ebc761a4e2fabf646e4957))
* **webapp:** handle slow and failed loads in the Emulator ([#2356](https://github.com/rom-weaver/rom-weaver/issues/2356)) ([a333c58](https://github.com/rom-weaver/rom-weaver/commit/a333c58e6395cbd72fa41ad0da1ed90166a944d1))
* **webapp:** honor cancel while a job or the engine is starting ([#2322](https://github.com/rom-weaver/rom-weaver/issues/2322)) ([8cd5f47](https://github.com/rom-weaver/rom-weaver/commit/8cd5f4769bb5368218bbfd2e3ab0c13fbe07621e))
* **webapp:** keep a game's saves when storage fails ([#2345](https://github.com/rom-weaver/rom-weaver/issues/2345)) ([ffd2649](https://github.com/rom-weaver/rom-weaver/commit/ffd26496fde2ed596c5958d206ac49fe50344cd9))
* **webapp:** keep a job alive when the device sleeps during it ([#2323](https://github.com/rom-weaver/rom-weaver/issues/2323)) ([40c7912](https://github.com/rom-weaver/rom-weaver/commit/40c791245d10889fb2954d3d092c3395dedc7357))
* **webapp:** keep a newer emulator save when an older tab of the game is hidden ([#2317](https://github.com/rom-weaver/rom-weaver/issues/2317)) ([078466d](https://github.com/rom-weaver/rom-weaver/commit/078466ddabfdee52e1cfe19c82262c83c8f97f35))
* **webapp:** keep Create and Trim going and let them run again ([#2351](https://github.com/rom-weaver/rom-weaver/issues/2351)) ([e8335f6](https://github.com/rom-weaver/rom-weaver/commit/e8335f6b4dd1b5229b4045d665b029585adca646))
* **webapp:** keep loading a ROM on Apply when the same ROM is added again ([#2319](https://github.com/rom-weaver/rom-weaver/issues/2319)) ([9e2322a](https://github.com/rom-weaver/rom-weaver/commit/9e2322a4d9bbb5eb34b5d65af014e764ff1b8760))
* **webapp:** keep PlayStation saves and held memory cards ([#2233](https://github.com/rom-weaver/rom-weaver/issues/2233)) ([5573b24](https://github.com/rom-weaver/rom-weaver/commit/5573b24c2fe230e2c1d640de0176913c7b121034))
* **webapp:** keep progress bars on phone screens ([#2216](https://github.com/rom-weaver/rom-weaver/issues/2216)) ([0b81fe3](https://github.com/rom-weaver/rom-weaver/commit/0b81fe3bce30471c247515321bd2a5315c2014a2))
* **webapp:** keep startup, reset and the log from getting stuck ([#2357](https://github.com/rom-weaver/rom-weaver/issues/2357)) ([6c053fd](https://github.com/rom-weaver/rom-weaver/commit/6c053fd638dcd36649f90746685115385f116146))
* **webapp:** keep the boot check's audio context when EmulatorJS probes the sample rate ([#2369](https://github.com/rom-weaver/rom-weaver/issues/2369)) ([328c19d](https://github.com/rom-weaver/rom-weaver/commit/328c19da1848ab54f7510246973ee2ec2624538d))
* **webapp:** keep the game being played when an Apply run finishes ([#2347](https://github.com/rom-weaver/rom-weaver/issues/2347)) ([69e3315](https://github.com/rom-weaver/rom-weaver/commit/69e3315c5d8378cc628696d2af8c595dfe584162))
* **webapp:** keep the one patch picked from an archive when the patch list changes ([#2318](https://github.com/rom-weaver/rom-weaver/issues/2318)) ([2ac4b39](https://github.com/rom-weaver/rom-weaver/commit/2ac4b395c585c04dcf6c4f960d4eaa67ef2c4ff0))
* **webapp:** keep the page responsive with many files ([#2353](https://github.com/rom-weaver/rom-weaver/issues/2353)) ([82690ee](https://github.com/rom-weaver/rom-weaver/commit/82690eef5169ce4b062e42d0d8f8ef0618468752))
* **webapp:** let Identify retry a stalled download after Cancel ([#2352](https://github.com/rom-weaver/rom-weaver/issues/2352)) ([dd0d7ff](https://github.com/rom-weaver/rom-weaver/commit/dd0d7ff266ba9657586353b425b54d9003c13277))
* **webapp:** open the tool from search and settings on cheat pages ([#2196](https://github.com/rom-weaver/rom-weaver/issues/2196)) ([d840c6b](https://github.com/rom-weaver/rom-weaver/commit/d840c6b7a050a845b9220ffe249425b3b0a6e24c))
* **webapp:** show one file picker on conversion guides ([#2221](https://github.com/rom-weaver/rom-weaver/issues/2221)) ([ee0e503](https://github.com/rom-weaver/rom-weaver/commit/ee0e5033ee0b2109105cbe3c3e116b1069290c23))
* **webapp:** start the home page animation only once it is in view ([#2263](https://github.com/rom-weaver/rom-weaver/issues/2263)) ([27c607a](https://github.com/rom-weaver/rom-weaver/commit/27c607a7353060fca8220eb42fbe24abf229a15e))
* **webapp:** stop a late load from replacing the game in the Emulator ([#2348](https://github.com/rom-weaver/rom-weaver/issues/2348)) ([6eca08b](https://github.com/rom-weaver/rom-weaver/commit/6eca08badabd689311e9b88c4c3480861a6eb88f))
* **webapp:** stop a PPF Undo restore when its ROM or patch changes ([#2321](https://github.com/rom-weaver/rom-weaver/issues/2321)) ([037d64e](https://github.com/rom-weaver/rom-weaver/commit/037d64e7c335f89117e74d0a98d6db9a7db292e6))
* **webapp:** stop Apply from checking and extracting files twice ([#2350](https://github.com/rom-weaver/rom-weaver/issues/2350)) ([92427ce](https://github.com/rom-weaver/rom-weaver/commit/92427ceecc52d86f1a738fddc5eaafbdbb7cd746))
* **webapp:** stop Apply when it is cancelled while it prepares its files ([#2320](https://github.com/rom-weaver/rom-weaver/issues/2320)) ([615afae](https://github.com/rom-weaver/rom-weaver/commit/615afaeaede639225b493ba8264473aa91d1d29b))
* **webapp:** stop ignoring files dropped during a run ([#2354](https://github.com/rom-weaver/rom-weaver/issues/2354)) ([44d9a62](https://github.com/rom-weaver/rom-weaver/commit/44d9a629de3a01cdbcb3cd63a55ed5d99c208064))
* **webapp:** stop ios blurring installed app header ([#2211](https://github.com/rom-weaver/rom-weaver/issues/2211)) ([c4ba6d0](https://github.com/rom-weaver/rom-weaver/commit/c4ba6d0a6763e3034845fd2dbe02cb2714fb8041))
* **webapp:** stop old saves from coming back ([#2355](https://github.com/rom-weaver/rom-weaver/issues/2355)) ([9f1f5f4](https://github.com/rom-weaver/rom-weaver/commit/9f1f5f48f134ebdeb0fef07148e35167eab17b4f))
* **webapp:** stop work on a ROM that is replaced or removed on Apply ([#2264](https://github.com/rom-weaver/rom-weaver/issues/2264)) ([ffc00c7](https://github.com/rom-weaver/rom-weaver/commit/ffc00c7c566ee417fa487997fd256e1337f5d70b))
* **webapp:** store the in-game save when a game is stopped or replaced ([#2262](https://github.com/rom-weaver/rom-weaver/issues/2262)) ([99fec0a](https://github.com/rom-weaver/rom-weaver/commit/99fec0a72352271e5108803ce4bfc99f8ad57a46))
* **webapp:** turn off the EmulatorJS core cache ([#2303](https://github.com/rom-weaver/rom-weaver/issues/2303)) ([294f602](https://github.com/rom-weaver/rom-weaver/commit/294f6022267e73865388cdc939b4d3e33bace644))
* **webapp:** unify emulator and offline caches ([#2183](https://github.com/rom-weaver/rom-weaver/issues/2183)) ([974532b](https://github.com/rom-weaver/rom-weaver/commit/974532bdaf8f6e7881f79bbbcdce31bce17a1706))
* **webapp:** unlock iOS emulator audio during the tap that starts a game ([#2339](https://github.com/rom-weaver/rom-weaver/issues/2339)) ([aae500c](https://github.com/rom-weaver/rom-weaver/commit/aae500c4bd323552ba3eef694c29a7dd8f30a9e7))

### Accessibility

* **webapp:** give small controls a full 24px touch target ([#2277](https://github.com/rom-weaver/rom-weaver/issues/2277)) ([33745a5](https://github.com/rom-weaver/rom-weaver/commit/33745a55fbfdcd72691d7951727112492788f54c))
* **webapp:** make the compression slider a full touch target ([#2239](https://github.com/rom-weaver/rom-weaver/issues/2239)) ([f7d5ff6](https://github.com/rom-weaver/rom-weaver/commit/f7d5ff600ae157cc4b373d12d61ecdb740fb76f1))

### Performance Improvements

* **containers:** cut z3ds extract memory for frames up to 1 MiB ([#2230](https://github.com/rom-weaver/rom-weaver/issues/2230)) ([3cf8dc0](https://github.com/rom-weaver/rom-weaver/commit/3cf8dc0bae7599b2ab20475f65641f6517fe3ce1))
* **emulator:** run Nintendo 3DS games on a core that uses less memory ([#2294](https://github.com/rom-weaver/rom-weaver/issues/2294)) ([1b22245](https://github.com/rom-weaver/rom-weaver/commit/1b22245a331d7a156205fb8188ffdba9e8964076))
* **emulator:** run Nintendo 3DS games on a core with faster CPU emulation ([#2259](https://github.com/rom-weaver/rom-weaver/issues/2259)) ([e36f504](https://github.com/rom-weaver/rom-weaver/commit/e36f504f34feca522bd5949df1d3d802e16ba558))
* **patches:** inline the IPS per-byte record helpers ([#2184](https://github.com/rom-weaver/rom-weaver/issues/2184)) ([74764dd](https://github.com/rom-weaver/rom-weaver/commit/74764dd9928fa89bf05593f13bfee658a8e6413d))
* **webapp:** serve pages without a function ([#2186](https://github.com/rom-weaver/rom-weaver/issues/2186)) ([d102a02](https://github.com/rom-weaver/rom-weaver/commit/d102a0219dd5f1b4fa753941e7497c03f3c79871))
* **webapp:** skip the file listing when the offline app opens ([#2207](https://github.com/rom-weaver/rom-weaver/issues/2207)) ([8bd59fa](https://github.com/rom-weaver/rom-weaver/commit/8bd59fa320550cac7a14e8cb176a07a792fecf6f))
* **webapp:** speed up vector and float math in the PlayStation 2 core ([#2266](https://github.com/rom-weaver/rom-weaver/issues/2266)) ([8258d87](https://github.com/rom-weaver/rom-weaver/commit/8258d878e0d53f9f3208e4afaa34690270b84ba1))
* **webapp:** unpack emulator cores with webassembly ([#2217](https://github.com/rom-weaver/rom-weaver/issues/2217)) ([3a421bf](https://github.com/rom-weaver/rom-weaver/commit/3a421bf339ea84a088d7ee99ee47f15fe0a62716))

### Documentation

* add a terminal recipe for CHD extraction ([#2222](https://github.com/rom-weaver/rom-weaver/issues/2222)) ([a275b7a](https://github.com/rom-weaver/rom-weaver/commit/a275b7a235572ae37c4ae9c1aebc79c5fba94a97))
* add Spanish guides and link disc guides ([#2219](https://github.com/rom-weaver/rom-weaver/issues/2219)) ([33e7e0b](https://github.com/rom-weaver/rom-weaver/commit/33e7e0bf126538f5ba07d79f60dac6fac219cd4b))
* match guide titles to search terms ([#2187](https://github.com/rom-weaver/rom-weaver/issues/2187)) ([dc51f44](https://github.com/rom-weaver/rom-weaver/commit/dc51f441b326194973fda0933415910967430ec3))
* **seo:** add ROM header and Spanish CHD guides ([#2371](https://github.com/rom-weaver/rom-weaver/issues/2371)) ([4bee391](https://github.com/rom-weaver/rom-weaver/commit/4bee391668193cb9e2f7bfc83cbfeedb2a9d27f6))
* **seo:** keep page titles under 61 characters ([#2200](https://github.com/rom-weaver/rom-weaver/issues/2200)) ([0c14244](https://github.com/rom-weaver/rom-weaver/commit/0c14244507aa0fe6a2f2a9146ed85e9dc5fef116))

### Dependencies

* bump lzma-rust2 from 0.26.1 to 0.27.0 ([#2335](https://github.com/rom-weaver/rom-weaver/issues/2335)) ([31af2d8](https://github.com/rom-weaver/rom-weaver/commit/31af2d8731100412d77f056df8eb86fa17c2159e))
* bump mimalloc from 0.1.52 to 3.7.3 ([#2337](https://github.com/rom-weaver/rom-weaver/issues/2337)) ([0562dbc](https://github.com/rom-weaver/rom-weaver/commit/0562dbcc50ebdcd4cbb202354a6360001ecf8160))
* bump quick-xml from 0.42.0 to 0.43.0 ([#2336](https://github.com/rom-weaver/rom-weaver/issues/2336)) ([587fd43](https://github.com/rom-weaver/rom-weaver/commit/587fd4372eae8b819d3c77f89baa8f7254682c40))
* bump the actions group across 2 directories with 1 update ([#2340](https://github.com/rom-weaver/rom-weaver/issues/2340)) ([ef55b95](https://github.com/rom-weaver/rom-weaver/commit/ef55b9519ba94b63229427a36dc75cb4d03e805d))
* bump the build-toolchain group in /packages/rom-weaver-webapp with 2 updates ([#2332](https://github.com/rom-weaver/rom-weaver/issues/2332)) ([b206fc5](https://github.com/rom-weaver/rom-weaver/commit/b206fc576e4d896c3476fba05cc5c5a01ed9ee50))
* bump the linting group in /packages/rom-weaver-webapp with 3 updates ([#2334](https://github.com/rom-weaver/rom-weaver/issues/2334)) ([a16f7bd](https://github.com/rom-weaver/rom-weaver/commit/a16f7bd8ed58fc35269d4b3f3e8f705d3bfa153f))
* bump the other-webapp group in /packages/rom-weaver-webapp with 3 updates ([#2338](https://github.com/rom-weaver/rom-weaver/issues/2338)) ([1314df9](https://github.com/rom-weaver/rom-weaver/commit/1314df97edd10f9403046471343eee869614e4e7))
* bump the root-npm group with 2 updates ([#2331](https://github.com/rom-weaver/rom-weaver/issues/2331)) ([b35f251](https://github.com/rom-weaver/rom-weaver/commit/b35f251922a7a6272f3adee8385274a74e4e54f4))
* bump the rust-dependencies group with 4 updates ([#2333](https://github.com/rom-weaver/rom-weaver/issues/2333)) ([abc6b74](https://github.com/rom-weaver/rom-weaver/commit/abc6b74f3385212b6c624cc56eab66439ef6946c))

<details>
<summary>Internal</summary>

* block release pull requests with outdated notes ([#2185](https://github.com/rom-weaver/rom-weaver/issues/2185)) ([e619fcd](https://github.com/rom-weaver/rom-weaver/commit/e619fcd18c66a123d9fd5a59d883d14f5ed508b7))
* check release notes after a Dependabot merge ([#2198](https://github.com/rom-weaver/rom-weaver/issues/2198)) ([3652689](https://github.com/rom-weaver/rom-weaver/commit/365268930ecd78e762a600b9af3a5ac9ca447b28))
* **cli:** prove cheats and nested archives fail safely ([#2302](https://github.com/rom-weaver/rom-weaver/issues/2302)) ([1205e74](https://github.com/rom-weaver/rom-weaver/commit/1205e7435f97227f456caed239e0cb89d56b8c76))
* **cli:** prove save edits store the right value and never clobber ([#2299](https://github.com/rom-weaver/rom-weaver/issues/2299)) ([9c5fb14](https://github.com/rom-weaver/rom-weaver/commit/9c5fb14a4dac40bce23316a6bd49c710b4e33631))
* **cli:** prove trims never cut game data or lose archive files ([#2298](https://github.com/rom-weaver/rom-weaver/issues/2298)) ([27af215](https://github.com/rom-weaver/rom-weaver/commit/27af2156c5acd4bdcddb26c17d281b429a7304f6))
* **containers:** prove failed extracts and copies never lose files ([#2300](https://github.com/rom-weaver/rom-weaver/issues/2300)) ([498c7d6](https://github.com/rom-weaver/rom-weaver/commit/498c7d6b53dfc6bc51619cba5ebee2280a75e03b))
* **core:** check overlaps of masked save fields ([#2304](https://github.com/rom-weaver/rom-weaver/issues/2304)) ([f60a7ac](https://github.com/rom-weaver/rom-weaver/commit/f60a7accb727f57e1cfe27b51c9df0ff29de1473))
* fix the Windows and guardrail failures in the nightly run ([#2308](https://github.com/rom-weaver/rom-weaver/issues/2308)) ([838dd8f](https://github.com/rom-weaver/rom-weaver/commit/838dd8f5bfa5f50158ff236358a4088a9ecf22f4))
* let pull requests merge when no Mac runner arrives ([#2274](https://github.com/rom-weaver/rom-weaver/issues/2274)) ([f4a68a3](https://github.com/rom-weaver/rom-weaver/commit/f4a68a30638e518f1ce719a12121833ed748d89c))
* **quality:** widen weekly mutation testing to containers, CLI, saves, and webapp ([#2314](https://github.com/rom-weaver/rom-weaver/issues/2314)) ([8b5e8c6](https://github.com/rom-weaver/rom-weaver/commit/8b5e8c674f62536fdb42077240ec21d5b08edb30))
* reduce macos runner shortage failures ([#2209](https://github.com/rom-weaver/rom-weaver/issues/2209)) ([2c21592](https://github.com/rom-weaver/rom-weaver/commit/2c21592eefc26ea553449277fa5569d5a56033f2))
* **release:** fail a retry that would publish nothing ([#2197](https://github.com/rom-weaver/rom-weaver/issues/2197)) ([8eb9c29](https://github.com/rom-weaver/rom-weaver/commit/8eb9c29c9bee40f4adbd2e9ba36b66b983671849))
* **release:** let Retry release rerun release pull request runs ([#2195](https://github.com/rom-weaver/rom-weaver/issues/2195)) ([5848808](https://github.com/rom-weaver/rom-weaver/commit/58488084942f4ee52f299935dd356d36061c64c0))
* save main's WASM module right after a merge ([#2344](https://github.com/rom-weaver/rom-weaver/issues/2344)) ([ceb7e6a](https://github.com/rom-weaver/rom-weaver/commit/ceb7e6a4c237e9386f4f9838a0e972c8817e6e28))
* skip the intel mac emulator build on pull requests ([#2232](https://github.com/rom-weaver/rom-weaver/issues/2232)) ([0e85354](https://github.com/rom-weaver/rom-weaver/commit/0e85354228311b2c1a6515ea3f4b247d7e7359bf))
* speed up the typegen, checksum, and icon checks ([#2364](https://github.com/rom-weaver/rom-weaver/issues/2364)) ([b6cc43e](https://github.com/rom-weaver/rom-weaver/commit/b6cc43e5391c992890c40cefc4c093864bd3e2f7))
* stop mislabeling copied WASM in worktrees ([#2194](https://github.com/rom-weaver/rom-weaver/issues/2194)) ([00c28d0](https://github.com/rom-weaver/rom-weaver/commit/00c28d0c60f1d5a5c2a79cb7c6305296b7192506))
* **webapp:** clear cached cores before boot tests ([#2297](https://github.com/rom-weaver/rom-weaver/issues/2297)) ([9faa481](https://github.com/rom-weaver/rom-weaver/commit/9faa481866f638f85ecc64ee0bafb975dd4263b1))
* **webapp:** cover save, MSU-1, and DCP engine calls ([#2301](https://github.com/rom-weaver/rom-weaver/issues/2301)) ([99ef077](https://github.com/rom-weaver/rom-weaver/commit/99ef0774b60f02badb095ab3eb82ad45cd7940b1))
* **webapp:** give the reason for a lint exception where the guardrail reads it ([#2325](https://github.com/rom-weaver/rom-weaver/issues/2325)) ([4613e52](https://github.com/rom-weaver/rom-weaver/commit/4613e5239c1e350cb5d76c5b56f6bae2c64e9260))
* **webapp:** parse each anchor link target once ([#2193](https://github.com/rom-weaver/rom-weaver/issues/2193)) ([ec0a356](https://github.com/rom-weaver/rom-weaver/commit/ec0a356358440c75419df5a9165b45c9f8be82e6))
* **webapp:** prove loose discs, renamed files, and activity states load correctly ([#2341](https://github.com/rom-weaver/rom-weaver/issues/2341)) ([a928d24](https://github.com/rom-weaver/rom-weaver/commit/a928d2445a32f9b80780244fd132c58dbc9a4850))
* **webapp:** share setup between browser test files ([#2343](https://github.com/rom-weaver/rom-weaver/issues/2343)) ([77a712f](https://github.com/rom-weaver/rom-weaver/commit/77a712f6d642b0355591d9098d4bbb0b6c0521ef))
</details>
</details>

## [0.29.2](https://github.com/rom-weaver/rom-weaver/releases/tag/v0.29.2) (2026-12-23)

### Highlights

#### Improvements

* Download pages for offline use as one compressed file instead of over 100 separate requests ([#2173](https://github.com/rom-weaver/rom-weaver/issues/2173))

#### Fixes

* Load emulator cores, console BIOS files, and game identification data when browser storage is full, instead of failing after the download ([#2179](https://github.com/rom-weaver/rom-weaver/issues/2179))
* Create identical IPS, IPS32, and EBP patches no matter how many threads are used ([#2178](https://github.com/rom-weaver/rom-weaver/issues/2178))

<details>
<summary>All changes</summary>

[Compare v0.29.1...v0.29.2](https://github.com/rom-weaver/rom-weaver/compare/v0.29.1...v0.29.2)

### Bug Fixes

* **core:** keep inline thread pools off the global pool ([#2175](https://github.com/rom-weaver/rom-weaver/issues/2175)) ([010b72a](https://github.com/rom-weaver/rom-weaver/commit/010b72a497b8993341f2300b6f4c8af9fb06a9df))
* **patches:** match IPS create output across thread counts ([#2178](https://github.com/rom-weaver/rom-weaver/issues/2178)) ([8c44ddd](https://github.com/rom-weaver/rom-weaver/commit/8c44dddfdbd22a1bf373bf8cea94768e52e9c80f))
* **webapp:** load downloaded files when browser storage is full ([#2179](https://github.com/rom-weaver/rom-weaver/issues/2179)) ([140c52e](https://github.com/rom-weaver/rom-weaver/commit/140c52e9e3d4ad8f0163d6edf2720b2da2ef6ae3))

### Performance Improvements

* **webapp:** download offline pages as one file ([#2173](https://github.com/rom-weaver/rom-weaver/issues/2173)) ([c58095e](https://github.com/rom-weaver/rom-weaver/commit/c58095ec55607f66b89a4302958ed06ea2564cd2))

### Dependencies

* bump knip from 6.56.2 to 6.57.0 in /packages/rom-weaver-webapp in the linting group across 1 directory ([#2163](https://github.com/rom-weaver/rom-weaver/issues/2163)) ([9f7912b](https://github.com/rom-weaver/rom-weaver/commit/9f7912b51d868db28339541eb011fadc793d190a))
* bump the actions group across 2 directories with 2 updates ([#2165](https://github.com/rom-weaver/rom-weaver/issues/2165)) ([03095e0](https://github.com/rom-weaver/rom-weaver/commit/03095e0f9273c4463f7d5b4c09712b4349f72d96))

<details>
<summary>Internal</summary>

* **patches:** fail hung mutants with test deadlines ([#2180](https://github.com/rom-weaver/rom-weaver/issues/2180)) ([a64dc5f](https://github.com/rom-weaver/rom-weaver/commit/a64dc5f76b8a1827d0de5c845970490e17fdf8ec))
* run the wasm browser tests on the lighthouse runner ([#2174](https://github.com/rom-weaver/rom-weaver/issues/2174)) ([da5af77](https://github.com/rom-weaver/rom-weaver/commit/da5af77bf167bc426b9021b32970010aa32339f8))
* start the static webapp job without waiting for wasm ([#2172](https://github.com/rom-weaver/rom-weaver/issues/2172)) ([d0a2114](https://github.com/rom-weaver/rom-weaver/commit/d0a21144ecbb809d6b002e3865a73dfdb8302a41))
* stop docs screenshot captures from timing out ([#2177](https://github.com/rom-weaver/rom-weaver/issues/2177)) ([002dcea](https://github.com/rom-weaver/rom-weaver/commit/002dceaa9fd33dacbf176c9747ac455f35bd6d30))
* **webapp:** fix version-dependent and lazy-load tests ([#2176](https://github.com/rom-weaver/rom-weaver/issues/2176)) ([fad6917](https://github.com/rom-weaver/rom-weaver/commit/fad6917df86dbfab935cfb33172a5a974fa79ec3))
</details>
</details>

## [0.29.1](https://github.com/rom-weaver/rom-weaver/releases/tag/v0.29.1) (2026-12-22)

### Highlights

#### Fixes

* Finish installing the app for offline use instead of stopping partway and retrying forever ([#2166](https://github.com/rom-weaver/rom-weaver/issues/2166))

<details>
<summary>All changes</summary>

[Compare v0.29.0...v0.29.1](https://github.com/rom-weaver/rom-weaver/compare/v0.29.0...v0.29.1)

### Bug Fixes

* **webapp:** let the offline install finish ([#2166](https://github.com/rom-weaver/rom-weaver/issues/2166)) ([65ecb23](https://github.com/rom-weaver/rom-weaver/commit/65ecb239457794601003c02372498b77791a5b19))

### Documentation

* **patches:** explain snes interleave detection ([#2168](https://github.com/rom-weaver/rom-weaver/issues/2168)) ([73d6365](https://github.com/rom-weaver/rom-weaver/commit/73d63656ff9ce6945ef7d58cf8bb7298a1745347))

### Dependencies

* bump cc from 1.14.0 to 1.15.0 in the rust-dependencies group ([#2164](https://github.com/rom-weaver/rom-weaver/issues/2164)) ([576d1e2](https://github.com/rom-weaver/rom-weaver/commit/576d1e23192caab60a2addd13be2ce8688ed9874))

<details>
<summary>Internal</summary>

* **cli:** split four large command files into modules ([#2159](https://github.com/rom-weaver/rom-weaver/issues/2159)) ([c125650](https://github.com/rom-weaver/rom-weaver/commit/c125650cf085e56b5a67f534e077bc91ed36380b))
* **emulator-runtime:** reuse published runtimes on release PRs ([#2158](https://github.com/rom-weaver/rom-weaver/issues/2158)) ([efe2a0f](https://github.com/rom-weaver/rom-weaver/commit/efe2a0ff55e1ede74389b4ec3ccf4c2a98a14c1d))
* **release:** stage and publish darwin packages on Linux unless a source build is needed ([#2161](https://github.com/rom-weaver/rom-weaver/issues/2161)) ([9211b14](https://github.com/rom-weaver/rom-weaver/commit/9211b1463ae6adcf140189c18bf6d99e26bba679))
* **wasm:** reuse main's signed module on the release pull request ([#2169](https://github.com/rom-weaver/rom-weaver/issues/2169)) ([59032b7](https://github.com/rom-weaver/rom-weaver/commit/59032b7c55cc78c3e55eacb48aa326415ee4d1d1))
</details>
</details>

## [0.29.0](https://github.com/rom-weaver/rom-weaver/releases/tag/v0.29.0) (2026-12-22)

### Highlights

#### New features

* Play MSU-1 games in Test ROM, check their audio, rename audio packs to match the patched ROM, and bundle packs in archives and weaves (#2020, #2000)
* Convert discs straight from guides and Home, and decode ECM disc images (#2012, #2032)
* Write RetroArch playlists for identified games from the Identify page or `tools lpl` ([#2035](https://github.com/rom-weaver/rom-weaver/issues/2035))
* Try patching with built-in sample files from the Apply guide and the empty Apply menu ([#2011](https://github.com/rom-weaver/rom-weaver/issues/2011))
* Hash several files at once with `checksum`, verify against a checksum list, use hex offsets, and name archive members ([#2117](https://github.com/rom-weaver/rom-weaver/issues/2117))
* Get the RetroAchievements hash on the Checksum page ([#2029](https://github.com/rom-weaver/rom-weaver/issues/2029))
* Reset any finished tool with Clear and start over ([#2098](https://github.com/rom-weaver/rom-weaver/issues/2098))
* Turn off the support prompt in settings; it now appears under the download button ([#2124](https://github.com/rom-weaver/rom-weaver/issues/2124))

#### Improvements

* Redesigned home page built around a single file drop, with a Test ROM button on input cards (#2097, #2049)
* Apply keeps its button in reach and says "Download again" after finishing (#2120, #2142)
* PlayStation and Saturn discs load on demand in the Test player, and the stored ROM is played without a memory copy (#2130, #2109)
* Follow browser format guides with screenshots and fixes for common errors, and check your steps with practice files in most of them ([#2156](https://github.com/rom-weaver/rom-weaver/issues/2156))
* Use the Apply page in Brazilian Portuguese, and read the Apply and converter guides in Brazilian Portuguese and Indonesian (#2156, #2013, #2043)
* Links to each tool and guide show their own titled preview card when shared ([#2156](https://github.com/rom-weaver/rom-weaver/issues/2156))

#### Fixes

* Patches made with the xdelta3 format now match xdelta3's output on tested inputs ([#2141](https://github.com/rom-weaver/rom-weaver/issues/2141))
* The Test player refreshes cached emulator files when they change ([#2129](https://github.com/rom-weaver/rom-weaver/issues/2129))
* Compress selects the right format for the ROM you drop ([#2042](https://github.com/rom-weaver/rom-weaver/issues/2042))
* Home's picker opens Files instead of the photo menu on iOS ([#2114](https://github.com/rom-weaver/rom-weaver/issues/2114))
* CLI JSON errors keep their specific error codes, and `checksum` fails when no requested hash is computed (#2083, #2086)

<details>
<summary>All changes</summary>

[Compare v0.28.0...v0.29.0](https://github.com/rom-weaver/rom-weaver/compare/v0.28.0...v0.29.0)

### Features

* add Indonesian disc conversion guides and clarify ROM workflows ([#2043](https://github.com/rom-weaver/rom-weaver/issues/2043)) ([c3229f8](https://github.com/rom-weaver/rom-weaver/commit/c3229f838d139d917012d42d9cec95aff89f9b37))
* add MSU-1 playback, audio checks, archives, and weaves ([#2020](https://github.com/rom-weaver/rom-weaver/issues/2020)) ([1d3356e](https://github.com/rom-weaver/rom-weaver/commit/1d3356efc2bbe5ac5ead2112936d3f5925a25d69))
* **cli:** checksum several files, --expect-in, hex offsets, and archive member names ([#2117](https://github.com/rom-weaver/rom-weaver/issues/2117)) ([5455c81](https://github.com/rom-weaver/rom-weaver/commit/5455c815a44bdc8a81790be12b5eaa2567b9be34))
* **containers:** decode ECM disc images ([#2032](https://github.com/rom-weaver/rom-weaver/issues/2032)) ([9ff93ab](https://github.com/rom-weaver/rom-weaver/commit/9ff93ab2b1610c75288546d07441f947cfa60201))
* **docs:** rank exact CLI flags first in Find and add error recovery steps ([#2119](https://github.com/rom-weaver/rom-weaver/issues/2119)) ([750eb1d](https://github.com/rom-weaver/rom-weaver/commit/750eb1d53f091d8e2c75980d98343239c8e50e52))
* rename MSU-1 audio packs to match the patched ROM ([#2000](https://github.com/rom-weaver/rom-weaver/issues/2000)) ([6247e73](https://github.com/rom-weaver/rom-weaver/commit/6247e7388670b956a1ecca2910b2d3a269f1dadf)), refs [#1994](https://github.com/rom-weaver/rom-weaver/issues/1994)
* **webapp:** add /convert-files page with shared compress and extract logic ([#2046](https://github.com/rom-weaver/rom-weaver/issues/2046)) ([8342267](https://github.com/rom-weaver/rom-weaver/commit/8342267ddbe6e8cffc80341e0fc12d0119c6cacd))
* **webapp:** add clear and start over after finish ([#2098](https://github.com/rom-weaver/rom-weaver/issues/2098)) ([374007e](https://github.com/rom-weaver/rom-weaver/commit/374007edfb41d69e0e5c166c91a170dfd0caf6bd))
* **webapp:** add file pickers to more how-to guides ([#2047](https://github.com/rom-weaver/rom-weaver/issues/2047)) ([9145739](https://github.com/rom-weaver/rom-weaver/commit/9145739f30aa6a86611a1d8f6e90ae716dcb50ff))
* **webapp:** add Test ROM button to input cards ([#2049](https://github.com/rom-weaver/rom-weaver/issues/2049)) ([2cb2335](https://github.com/rom-weaver/rom-weaver/commit/2cb233552b73952db1164d64eaec98a68b49735a))
* **webapp:** add the RA hash to the Checksum page ([#2029](https://github.com/rom-weaver/rom-weaver/issues/2029)) ([fef2eec](https://github.com/rom-weaver/rom-weaver/commit/fef2eece6badb66921d342e74545d0684bab876c))
* **webapp:** convert discs from guides and Home ([#2012](https://github.com/rom-weaver/rom-weaver/issues/2012)) ([1088c96](https://github.com/rom-weaver/rom-weaver/commit/1088c9696a4d6f4641016cf4c445aeec37131fb4))
* **webapp:** give each page its own link preview and expand format guides ([#2156](https://github.com/rom-weaver/rom-weaver/issues/2156)) ([2a9a0ce](https://github.com/rom-weaver/rom-weaver/commit/2a9a0cec8aba2a4e3c9a53f2b80d76fe707e57aa))
* **webapp:** remove duplicate desktop nav controls and quiet Support ([#2082](https://github.com/rom-weaver/rom-weaver/issues/2082)) ([738bd50](https://github.com/rom-weaver/rom-weaver/commit/738bd50490421567c8d88453e5a7981b5afa603c))
* **webapp:** rename play route to rom-emulator ([#2126](https://github.com/rom-weaver/rom-weaver/issues/2126)) ([3cc4acc](https://github.com/rom-weaver/rom-weaver/commit/3cc4acc9935b46b32d4628761f970fd966830b3c))
* **webapp:** show the support prompt under the download, and add a setting to turn it off ([#2124](https://github.com/rom-weaver/rom-weaver/issues/2124)) ([99e5af1](https://github.com/rom-weaver/rom-weaver/commit/99e5af107b100b4e23be28d798c42b53c0dd6f20))
* **webapp:** try patching with sample files ([#2011](https://github.com/rom-weaver/rom-weaver/issues/2011)) ([edf9131](https://github.com/rom-weaver/rom-weaver/commit/edf9131bbd1c223dd7818f062de22aed8a3ae518))
* **webapp:** use Play shorthand while keeping Play and Test SEO ([#2050](https://github.com/rom-weaver/rom-weaver/issues/2050)) ([2268e11](https://github.com/rom-weaver/rom-weaver/commit/2268e11b91047697752ea4a421864eb9843af7a9))
* write RetroArch playlists for identified games ([#2035](https://github.com/rom-weaver/rom-weaver/issues/2035)) ([1be2f7d](https://github.com/rom-weaver/rom-weaver/commit/1be2f7d075fa259ba1df843886552767d6d50492))

### User Experience

* **cli:** clarify patch apply and validate errors, help, and ROM argument ([#2118](https://github.com/rom-weaver/rom-weaver/issues/2118)) ([ad8045f](https://github.com/rom-weaver/rom-weaver/commit/ad8045f740b823b711ca979407895672cf9666f5))
* **webapp:** explain CD track downloads ([#2009](https://github.com/rom-weaver/rom-weaver/issues/2009)) ([aacecaf](https://github.com/rom-weaver/rom-weaver/commit/aacecaf691804163a2c87a06a49cbaad776ce80a))
* **webapp:** keep the Apply button in reach and say "Download again" ([#2120](https://github.com/rom-weaver/rom-weaver/issues/2120)) ([0c7c6ff](https://github.com/rom-weaver/rom-weaver/commit/0c7c6ffb0efaad6d7e9e3322bb471892f83f7dff))
* **webapp:** make Apply easier to reach and results clearer ([#2016](https://github.com/rom-weaver/rom-weaver/issues/2016)) ([328865f](https://github.com/rom-weaver/rom-weaver/commit/328865f2f7a7f94af743a902ca618765513d8d78))
* **webapp:** open the support links without a leave-page warning ([#2132](https://github.com/rom-weaver/rom-weaver/issues/2132)) ([b8efe8c](https://github.com/rom-weaver/rom-weaver/commit/b8efe8c199501b70b0617c022ee48e80b6ad80b3))
* **webapp:** redesign the home page around a file drop ([#2097](https://github.com/rom-weaver/rom-weaver/issues/2097)) ([ba3774b](https://github.com/rom-weaver/rom-weaver/commit/ba3774b41c478f87a673dd87618bdb0a5d4b0aa4))
* **webapp:** restyle the drop route dialog and name the emulator choice Emulate ([#2133](https://github.com/rom-weaver/rom-weaver/issues/2133)) ([5ea4754](https://github.com/rom-weaver/rom-weaver/commit/5ea4754b7cece8c7bb025bee2dbc20fb2b7449d8))
* **webapp:** separate readout type and underline doc crumbs ([#2088](https://github.com/rom-weaver/rom-weaver/issues/2088)) ([f688e70](https://github.com/rom-weaver/rom-weaver/commit/f688e70fb09310766a40d6acda45eae1c97328e9))
* **webapp:** shorten the download again button ([#2142](https://github.com/rom-weaver/rom-weaver/issues/2142)) ([ccf4538](https://github.com/rom-weaver/rom-weaver/commit/ccf4538e550fe06e6bd9da25a6f7d16e2ad15ea3))
* **webapp:** span landing hero title above diagram on desktop ([#2090](https://github.com/rom-weaver/rom-weaver/issues/2090)) ([f2e765e](https://github.com/rom-weaver/rom-weaver/commit/f2e765e981ea7a2689ef44d057f0d1d0d0f83080))
* **webapp:** tighten Apply empty hero, run button, and status cues ([#2034](https://github.com/rom-weaver/rom-weaver/issues/2034)) ([4eaf322](https://github.com/rom-weaver/rom-weaver/commit/4eaf322c2e86f442d48a6529d0c7051728edc04d))

### Bug Fixes

* **ci:** match uncompared preflight title in docker-smoke ([#2044](https://github.com/rom-weaver/rom-weaver/issues/2044)) ([38d0c0a](https://github.com/rom-weaver/rom-weaver/commit/38d0c0a123ecf4826dadeb0ccac5f3fce74e6db4))
* **cli:** accumulate repeated patch checksum flags ([#2085](https://github.com/rom-weaver/rom-weaver/issues/2085)) ([71ac3c0](https://github.com/rom-weaver/rom-weaver/commit/71ac3c0035bc3a359bc7ddd15c1058ee5da30f1b))
* **cli:** fail checksum when no requested hash is computed ([#2086](https://github.com/rom-weaver/rom-weaver/issues/2086)) ([712f8f7](https://github.com/rom-weaver/rom-weaver/commit/712f8f7c8ed97f86cb3277f2b761d2666e473e16))
* **cli:** infer plain ROM output on dry-run ([#2087](https://github.com/rom-weaver/rom-weaver/issues/2087)) ([b58075c](https://github.com/rom-weaver/rom-weaver/commit/b58075cf1a2ea5f9e72b29d23492b85287c3c9d9))
* **cli:** keep selection list prompt example in range ([#2084](https://github.com/rom-weaver/rom-weaver/issues/2084)) ([51666c6](https://github.com/rom-weaver/rom-weaver/commit/51666c656a4587abba4d741ca63cd69d716c3961))
* **cli:** preserve specific error codes in JSON error output ([#2083](https://github.com/rom-weaver/rom-weaver/issues/2083)) ([f7e801a](https://github.com/rom-weaver/rom-weaver/commit/f7e801a4b5b56b1b742be26cb14a91560d13d105))
* **patches:** match xdelta3's multi-group Huffman encoder on tested inputs ([#2141](https://github.com/rom-weaver/rom-weaver/issues/2141)) ([5e7c53d](https://github.com/rom-weaver/rom-weaver/commit/5e7c53d50087e1b2e449c2b3e263c39dfe5bd566))
* **webapp:** align mobile menu, footer, and save editor head ([#2030](https://github.com/rom-weaver/rom-weaver/issues/2030)) ([21c682e](https://github.com/rom-weaver/rom-weaver/commit/21c682e80184825ecc67cc7b261c5eb741112ede))
* **webapp:** auto-select ROM-specific format in Compress ([#2042](https://github.com/rom-weaver/rom-weaver/issues/2042)) ([9141425](https://github.com/rom-weaver/rom-weaver/commit/914142557eccb0f70462a5802539f5c81e34238e))
* **webapp:** invalidate EmulatorJS cache entries per-file by SHA-256 ([#2129](https://github.com/rom-weaver/rom-weaver/issues/2129)) ([33410e9](https://github.com/rom-weaver/rom-weaver/commit/33410e9310b9d540db87a44f5d944654997bd946))
* **webapp:** offer every log level in the logs dialog ([#2113](https://github.com/rom-weaver/rom-weaver/issues/2113)) ([9501237](https://github.com/rom-weaver/rom-weaver/commit/9501237f3eed993cfd89a986ea4d10cc9546ecee))
* **webapp:** open Files, not the photo menu, from the home picker on iOS ([#2114](https://github.com/rom-weaver/rom-weaver/issues/2114)) ([d07a98f](https://github.com/rom-weaver/rom-weaver/commit/d07a98fa6b90cab3ba89793387e43a836c829c1e))
* **webapp:** separate docs inline code from links and scroll the outline ([#2031](https://github.com/rom-weaver/rom-weaver/issues/2031)) ([41ac62b](https://github.com/rom-weaver/rom-weaver/commit/41ac62bb2400d53f1f7928dd61c8bde95aafc008))
* **webapp:** warm dark-mode surfaces and soften light-mode warp stripes ([#2033](https://github.com/rom-weaver/rom-weaver/issues/2033)) ([927d82a](https://github.com/rom-weaver/rom-weaver/commit/927d82a9abbe2ed852e264b98fa30ed8770305df))

### Localization

* **webapp:** add Brazilian Portuguese converters ([#2013](https://github.com/rom-weaver/rom-weaver/issues/2013)) ([b0450a3](https://github.com/rom-weaver/rom-weaver/commit/b0450a3aacffe62ba0fd399d4d1500b572ae64a4))

### Performance Improvements

* **emulator:** read PlayStation and Saturn discs on demand in the Test player ([#2130](https://github.com/rom-weaver/rom-weaver/issues/2130)) ([4bb29ef](https://github.com/rom-weaver/rom-weaver/commit/4bb29efacdd2d8250e3539efced68232ec57d42c))
* **webapp:** play the stored ROM file instead of a memory copy ([#2109](https://github.com/rom-weaver/rom-weaver/issues/2109)) ([b2e9358](https://github.com/rom-weaver/rom-weaver/commit/b2e93585f8a9c7917d88a13ba5b24028fdc5db52))
* **webapp:** trim idle desktop runners after a quiet period ([#2108](https://github.com/rom-weaver/rom-weaver/issues/2108)) ([15ef499](https://github.com/rom-weaver/rom-weaver/commit/15ef499f7ac17c90333db73cb99302db97ad60e9))

### Documentation

* fix feature map, file safety, RA hash, MSU-1 and save ID gaps ([#2116](https://github.com/rom-weaver/rom-weaver/issues/2116)) ([5cf0aa6](https://github.com/rom-weaver/rom-weaver/commit/5cf0aa6ba531e6997119860233bab2f582d93803))
* **seo:** expand 10 short doc meta descriptions ([#2107](https://github.com/rom-weaver/rom-weaver/issues/2107)) ([98c3c1e](https://github.com/rom-weaver/rom-weaver/commit/98c3c1eaafc09d4dba806360e3e6fd559c1bf445))

### Developer Experience

* **hooks:** skip pre-push checks on an already-checked tree ([#2137](https://github.com/rom-weaver/rom-weaver/issues/2137)) ([c7d6d20](https://github.com/rom-weaver/rom-weaver/commit/c7d6d2003f7b410da31baaa2961a4b6ea95f8734))

### Dependencies

* bump @types/react from 19.3.3 to 19.3.4 in /packages/rom-weaver-webapp in the react group ([#2144](https://github.com/rom-weaver/rom-weaver/issues/2144)) ([80b5ff4](https://github.com/rom-weaver/rom-weaver/commit/80b5ff4a904c4ed46c4ce56700c81a6e27bb58e0))
* bump itertools from 0.15.0 to 0.16.0 ([#2147](https://github.com/rom-weaver/rom-weaver/issues/2147)) ([e84bcc5](https://github.com/rom-weaver/rom-weaver/commit/e84bcc5dadf8ed8255088ad39bbb3f7ecd11ae63))
* bump the actions group across 3 directories with 3 updates ([#2041](https://github.com/rom-weaver/rom-weaver/issues/2041)) ([a960789](https://github.com/rom-weaver/rom-weaver/commit/a960789c9abf2597e4d9f6ba2459e7f507233492))
* bump the actions group across 3 directories with 5 updates ([#2151](https://github.com/rom-weaver/rom-weaver/issues/2151)) ([f08b9b0](https://github.com/rom-weaver/rom-weaver/commit/f08b9b075b8312ceab85cc65744aa7e1857fd66b))
* bump the build-toolchain group in /packages/rom-weaver-webapp with 2 updates ([#2148](https://github.com/rom-weaver/rom-weaver/issues/2148)) ([ffb558a](https://github.com/rom-weaver/rom-weaver/commit/ffb558a0c267b0cda3def60271103769c200ec12))
* bump the linting group in /packages/rom-weaver-webapp with 3 updates ([#2038](https://github.com/rom-weaver/rom-weaver/issues/2038)) ([1d5c377](https://github.com/rom-weaver/rom-weaver/commit/1d5c3776f7c54e207e8ef006f8352c3267c7c83b))
* bump the linting group in /packages/rom-weaver-webapp with 4 updates ([#2149](https://github.com/rom-weaver/rom-weaver/issues/2149)) ([3b81790](https://github.com/rom-weaver/rom-weaver/commit/3b81790231f537de285e4b9c29f41972f191d7d5))
* bump the other-webapp group in /packages/rom-weaver-webapp with 6 updates ([#2040](https://github.com/rom-weaver/rom-weaver/issues/2040)) ([af4b4f7](https://github.com/rom-weaver/rom-weaver/commit/af4b4f77cb0c461a8769ed00412e06d006171e91))
* bump the root-npm group with 3 updates ([#2039](https://github.com/rom-weaver/rom-weaver/issues/2039)) ([3a529f7](https://github.com/rom-weaver/rom-weaver/commit/3a529f797c2423e015c38c822e0d50bdbb485173))
* bump the root-npm group with 4 updates ([#2146](https://github.com/rom-weaver/rom-weaver/issues/2146)) ([c6cbf8b](https://github.com/rom-weaver/rom-weaver/commit/c6cbf8bf3f14a71526f427564ae5ab312ca016d1))
* bump the rust-dependencies group with 4 updates ([#2037](https://github.com/rom-weaver/rom-weaver/issues/2037)) ([960a925](https://github.com/rom-weaver/rom-weaver/commit/960a925f084adbd75b77ee1f6dcea32895c0737d))
* bump the rust-dependencies group with 5 updates ([#2145](https://github.com/rom-weaver/rom-weaver/issues/2145)) ([2219002](https://github.com/rom-weaver/rom-weaver/commit/22190025df28f01f41675120bf0e08141562cb6a))
* bump vite from 8.4.1 to 8.4.2 in /packages/rom-weaver-webapp in the build-toolchain group ([#2036](https://github.com/rom-weaver/rom-weaver/issues/2036)) ([bb8ff78](https://github.com/rom-weaver/rom-weaver/commit/bb8ff78a617d58b26eb7e80079870306de482a52))

<details>
<summary>Internal</summary>

* build Intel macOS runtime on Apple Silicon ([#2004](https://github.com/rom-weaver/rom-weaver/issues/2004)) ([2ba24cf](https://github.com/rom-weaver/rom-weaver/commit/2ba24cf912eb980cd12dc41ec0fdf4f58c440e69))
* cache Model Context Protocol discovery documents at the edge ([#2008](https://github.com/rom-weaver/rom-weaver/issues/2008)) ([4d4d003](https://github.com/rom-weaver/rom-weaver/commit/4d4d00359ba92b97e5d0677d9cb2b39775b36fe6))
* **checksum:** kill checksum and core mutation survivors ([#2136](https://github.com/rom-weaver/rom-weaver/issues/2136)) ([f3f3ace](https://github.com/rom-weaver/rom-weaver/commit/f3f3acefdc9650487e75892481ba9564df4bc41e))
* **checksum:** kill identify_pack_v1 mutation survivors ([#2135](https://github.com/rom-weaver/rom-weaver/issues/2135)) ([42141c1](https://github.com/rom-weaver/rom-weaver/commit/42141c1549e2e75587eb3d2b7893b43970317cbe))
* classify ci.yml edits by the job they touch ([#2112](https://github.com/rom-weaver/rom-weaver/issues/2112)) ([4ab5587](https://github.com/rom-weaver/rom-weaver/commit/4ab5587eb40a8b9cad62edd475314a458aa7e334))
* **cli:** compare lpl output paths portably ([#2134](https://github.com/rom-weaver/rom-weaver/issues/2134)) ([514fac3](https://github.com/rom-weaver/rom-weaver/commit/514fac3993d3099f416da43f6b210b0adb5201ae))
* **cli:** cover the checksum variant hint, multi-file --expect-in, and multi-file archive members ([#2122](https://github.com/rom-weaver/rom-weaver/issues/2122)) ([0ff1f90](https://github.com/rom-weaver/rom-weaver/commit/0ff1f90876227ab2c5f14520127693d16d7a99d5))
* cut cold build time with thin LTO, checked-in libarchive bindings and a narrower dev profile ([#2115](https://github.com/rom-weaver/rom-weaver/issues/2115)) ([3917e7d](https://github.com/rom-weaver/rom-weaver/commit/3917e7d36e544ebe1c2a1906c702e7e6da6db403))
* **docker:** wait for the hidden checksum in the smoke test ([#2019](https://github.com/rom-weaver/rom-weaver/issues/2019)) ([0d25a6e](https://github.com/rom-weaver/rom-weaver/commit/0d25a6e30755fb53dce4c7302a8e015a7e91b038))
* **emulator-runtime:** refresh the stuck Windows cargo cache ([#2101](https://github.com/rom-weaver/rom-weaver/issues/2101)) ([f49af55](https://github.com/rom-weaver/rom-weaver/commit/f49af550ec9db901ff753c2278a6206989386859))
* give each emulator runtime leg its own cargo cache ([#2105](https://github.com/rom-weaver/rom-weaver/issues/2105)) ([d6ab86c](https://github.com/rom-weaver/rom-weaver/commit/d6ab86c07cd745630b532bafc9c0f29d1831a8f8))
* keep the support prompt out of the README video and raise its quality ([#2045](https://github.com/rom-weaver/rom-weaver/issues/2045)) ([900f961](https://github.com/rom-weaver/rom-weaver/commit/900f9614d6b98b1b44a1128d7dbf2d4f8c2fb321))
* key the emulator runtime only on its build steps ([#2093](https://github.com/rom-weaver/rom-weaver/issues/2093)) ([eb9b440](https://github.com/rom-weaver/rom-weaver/commit/eb9b4404bfa971ac2a036746b95266dd0aa0b244))
* leave the Rosetta emulator leg to the nightly on main pushes ([#2104](https://github.com/rom-weaver/rom-weaver/issues/2104)) ([f3e688d](https://github.com/rom-weaver/rom-weaver/commit/f3e688d252f186b3dc75b5f71712400096d2c07a))
* let emulator-runtime.yml edits run only the emulator jobs ([#2110](https://github.com/rom-weaver/rom-weaver/issues/2110)) ([0ea9e9d](https://github.com/rom-weaver/rom-weaver/commit/0ea9e9d55764a969644aef3fedb5a678901c848f))
* **patches:** kill mutation survivors in the BPS, IPS and RUP formats ([#2139](https://github.com/rom-weaver/rom-weaver/issues/2139)) ([2101ed3](https://github.com/rom-weaver/rom-weaver/commit/2101ed34f7886227080d920f5912d28bfa93f2bc))
* **patches:** kill mutation survivors in the smaller patch formats ([#2138](https://github.com/rom-weaver/rom-weaver/issues/2138)) ([0ba2012](https://github.com/rom-weaver/rom-weaver/commit/0ba2012af2fba5c6bf27a91bec92dc9e7b55f877))
* **patches:** kill mutation survivors in the SOLID, HDiffPatch and VCDIFF formats ([#2140](https://github.com/rom-weaver/rom-weaver/issues/2140)) ([2820189](https://github.com/rom-weaver/rom-weaver/commit/2820189d81e78fa68cbbea4ef0ce3d3387b2583c))
* **patches:** pin djw symbol and mtf bounds ([#2155](https://github.com/rom-weaver/rom-weaver/issues/2155)) ([fcee3c2](https://github.com/rom-weaver/rom-weaver/commit/fcee3c2cbcb7952a106d9784d7cf3b83686289af))
* **patches:** pin lzma out-of-memory error coding ([#2154](https://github.com/rom-weaver/rom-weaver/issues/2154)) ([1c67a2b](https://github.com/rom-weaver/rom-weaver/commit/1c67a2b0f53961f2de43830571ea800c94f8b6b7))
* publish Windows zips and winget updates ([#1758](https://github.com/rom-weaver/rom-weaver/issues/1758)) ([ec98f45](https://github.com/rom-weaver/rom-weaver/commit/ec98f45b9c39300c43617090a9f73571567b8293))
* retry emulator fixture downloads ([#2095](https://github.com/rom-weaver/rom-weaver/issues/2095)) ([0cbd8c9](https://github.com/rom-weaver/rom-weaver/commit/0cbd8c9c3416c04aafd6fb0fada076fde2ef4c1e))
* reuse the build cache when loading the image for the docker smoke ([#2099](https://github.com/rom-weaver/rom-weaver/issues/2099)) ([3c49300](https://github.com/rom-weaver/rom-weaver/commit/3c49300e52dfed60bd8217aeb887a0744ea2539a))
* reuse the webapp buildcache in the prebuilt Docker legs ([#2103](https://github.com/rom-weaver/rom-weaver/issues/2103)) ([e9b0561](https://github.com/rom-weaver/rom-weaver/commit/e9b0561869377381723efa0e47c66587187f6170))
* run the dependency advisory scans inside repo-lint ([#2111](https://github.com/rom-weaver/rom-weaver/issues/2111)) ([40675ff](https://github.com/rom-weaver/rom-weaver/commit/40675ff64331cbb157c416652c658fe5c21502c3))
* run WebKit E2E in the nightly instead of on main pushes ([#2102](https://github.com/rom-weaver/rom-weaver/issues/2102)) ([6735008](https://github.com/rom-weaver/rom-weaver/commit/6735008b676aa9b3e9dba2a3ba5c0da23c74dbb8))
* run webkit e2e on pull requests only for webkit-specific changes ([#2096](https://github.com/rom-weaver/rom-weaver/issues/2096)) ([e4a0109](https://github.com/rom-weaver/rom-weaver/commit/e4a0109c09515ce54efa1e52d4d6a67ed21bb569))
* run windows emulator tests in the msvc build environment ([#2092](https://github.com/rom-weaver/rom-weaver/issues/2092)) ([c3bfdf7](https://github.com/rom-weaver/rom-weaver/commit/c3bfdf72fdbae9c615700a5e5ca928f3e5669188))
* skip both darwin emulator legs on pull requests that reuse the runtime ([#2100](https://github.com/rom-weaver/rom-weaver/issues/2100)) ([b55a364](https://github.com/rom-weaver/rom-weaver/commit/b55a364508bf3c56fb624c641316b59a3b7cd221))
* skip the rosetta emulator leg on pull requests that reuse the runtime ([#2094](https://github.com/rom-weaver/rom-weaver/issues/2094)) ([8acbb1e](https://github.com/rom-weaver/rom-weaver/commit/8acbb1ead544f90c9c50c50e9d6cee10c2ffdb05))
* **webapp:** accept uncompared patch checks in captures ([#2157](https://github.com/rom-weaver/rom-weaver/issues/2157)) ([0c18f55](https://github.com/rom-weaver/rom-weaver/commit/0c18f55ae1ad8dded7325b19b8ec7964122e866f))
* **webapp:** run the Pages asset Function for the wasm only ([#2018](https://github.com/rom-weaver/rom-weaver/issues/2018)) ([c061894](https://github.com/rom-weaver/rom-weaver/commit/c06189428fd0dbcc0837ef20f2a2334bdc996dc3))
</details>
</details>

## [0.28.0](https://github.com/rom-weaver/rom-weaver/releases/tag/v0.28.0) (2026-12-11)

### Highlights

#### New features

* Compute RetroAchievements hashes for ROMs and disc images across 22 consoles, from `checksum`, `identify`, and `ingest` reports ([#2002](https://github.com/rom-weaver/rom-weaver/issues/2002))
* Compress now points Xbox disc images to Trim when you ask for XISO output, with a "Trim to XISO instead" button in the webapp ([#2001](https://github.com/rom-weaver/rom-weaver/issues/2001))

<details>
<summary>All changes</summary>

[Compare v0.27.0...v0.28.0](https://github.com/rom-weaver/rom-weaver/compare/v0.27.0...v0.28.0)

### Features

* **checksum:** add RetroAchievements hash support ([#2002](https://github.com/rom-weaver/rom-weaver/issues/2002)) ([0db94a3](https://github.com/rom-weaver/rom-weaver/commit/0db94a3f62a7c76d894ef0927feeeac7bb1f870b))
* **compress:** suggest trim when XISO output is requested ([#2001](https://github.com/rom-weaver/rom-weaver/issues/2001)) ([2a78371](https://github.com/rom-weaver/rom-weaver/commit/2a78371d6b53f3652ce4cd7653bdcbe03ae87bdf))

<details>
<summary>Internal</summary>

* cache offline-copy pages at the edge ([#2005](https://github.com/rom-weaver/rom-weaver/issues/2005)) ([7ee0c60](https://github.com/rom-weaver/rom-weaver/commit/7ee0c6052c085576a65c2bd81fdd21c2cc6e3748))
* speed up releases and release pull request CI ([#2003](https://github.com/rom-weaver/rom-weaver/issues/2003)) ([5a8f3e0](https://github.com/rom-weaver/rom-weaver/commit/5a8f3e0428f90220070415e671fa010dc258cd6f))
</details>
</details>

## [0.27.0](https://github.com/rom-weaver/rom-weaver/releases/tag/v0.27.0) (2026-12-11)

### Highlights

#### New features

* Edit saves across GameCube, PlayStation 2, Wii, PSP, Dreamcast, Nintendo 3DS, and PC in Save Editor (still in beta) ([#1997](https://github.com/rom-weaver/rom-weaver/issues/1997))
* Start fresh saves for Super Mario 64, Mario Kart 64, and GoldenEye 007 in Save Editor (still in beta) ([#1997](https://github.com/rom-weaver/rom-weaver/issues/1997))
* Check whether a patched game boots with Verify boot after Apply, including Famicom Disk System and Saturn games (#942, #1964)
* Test whether ROMs boot from the command line on Linux x64, macOS, and Windows x64 ([#911](https://github.com/rom-weaver/rom-weaver/issues/911))
* Edit saves for more Nintendo 64, PlayStation, and Saturn games in Save Editor (still in beta) (#1942, #1943, #1953)
* Open PS3 .psv exports, PSP .vmp cards, and combined Nintendo 64 emulator saves in Save Editor (still in beta) ([#1957](https://github.com/rom-weaver/rom-weaver/issues/1957))

#### Improvements

* Find games by system or name and pick the file, region, or card block in Save Editor (still in beta) (#1941, #1957, #1969, #1975)
* Choose which save to edit when a PlayStation 2 card holds multiple saves for the same game in Save Editor (still in beta) ([#1997](https://github.com/rom-weaver/rom-weaver/issues/1997))
* Undo Reset all until your next edit in Save Editor (still in beta) ([#1957](https://github.com/rom-weaver/rom-weaver/issues/1957))
* Download edited saves as ZIP or 7z archives from Save Editor (still in beta) ([#1941](https://github.com/rom-weaver/rom-weaver/issues/1941))

#### Fixes

* Japanese Pokémon Gold and Silver saves no longer open as Crystal in Save Editor (still in beta) ([#1961](https://github.com/rom-weaver/rom-weaver/issues/1961))

<details>
<summary>All changes</summary>

[Compare v0.26.1...v0.27.0](https://github.com/rom-weaver/rom-weaver/compare/v0.26.1...v0.27.0)

### Features

* **cli:** add ROM tests on Linux, macOS, and Windows ([#911](https://github.com/rom-weaver/rom-weaver/issues/911)) ([ddc3240](https://github.com/rom-weaver/rom-weaver/commit/ddc32407a3c8c8367154515a3b42a2d4daab3119))
* **save:** add Blast Corps, Crash Bandicoot, and Tales of Phantasia editors ([#1942](https://github.com/rom-weaver/rom-weaver/issues/1942)) ([9a40be8](https://github.com/rom-weaver/rom-weaver/commit/9a40be8ded42b7be621d135fed183f423934b5cf))
* **save:** add GameCube, PlayStation 2, Wii, PlayStation Portable, Dreamcast, 3DS, and PC save editors and fresh Nintendo 64 saves ([#1997](https://github.com/rom-weaver/rom-weaver/issues/1997)) ([4d2d04b](https://github.com/rom-weaver/rom-weaver/commit/4d2d04b830c68f6a3e518b501fb713ebdb7486e0))
* **save:** add Nintendo 64, PlayStation and Saturn save editors and take the Save Editor out of beta ([#1953](https://github.com/rom-weaver/rom-weaver/issues/1953)) ([1c26e55](https://github.com/rom-weaver/rom-weaver/commit/1c26e5513530f310b5f179cdf0a504470ed50606))
* **save:** group a game's regions and card blocks on one browse card ([#1975](https://github.com/rom-weaver/rom-weaver/issues/1975)) ([82bb211](https://github.com/rom-weaver/rom-weaver/commit/82bb211f16322c38d8d62fb3971c20aa829a64c1))
* **save:** read Controller Pak notes and add Mystical Ninja Starring Goemon ([#1943](https://github.com/rom-weaver/rom-weaver/issues/1943)) ([ac6059c](https://github.com/rom-weaver/rom-weaver/commit/ac6059c72ea1aea777004fe07ddaed34ff0e0b5c))
* **save:** recognize more saves, open .psv, .vmp and combined N64 files, and undo Reset all ([#1957](https://github.com/rom-weaver/rom-weaver/issues/1957)) ([d4be630](https://github.com/rom-weaver/rom-weaver/commit/d4be6304ec343803539ed60fae363b395c78a0ae))
* **webapp:** add Find & browse to the save editor ([#1941](https://github.com/rom-weaver/rom-weaver/issues/1941)) ([5bb4cc3](https://github.com/rom-weaver/rom-weaver/commit/5bb4cc359a645b69a9c51a16e0f459f3580a727d))
* **webapp:** mark Save Editor beta, add alpha-tools setting ([#1968](https://github.com/rom-weaver/rom-weaver/issues/1968)) ([ac92ca9](https://github.com/rom-weaver/rom-weaver/commit/ac92ca9cb8c42d9fa674569583228c89bb61bab0))
* **webapp:** verify that an Apply result boots ([#942](https://github.com/rom-weaver/rom-weaver/issues/942)) ([f7e9e23](https://github.com/rom-weaver/rom-weaver/commit/f7e9e237ce27f89fdfd2840aeec304dd77c66ee2))

### User Experience

* **webapp:** index What's new, keep alpha views and /tools/ noindex ([#1976](https://github.com/rom-weaver/rom-weaver/issues/1976)) ([71f14e4](https://github.com/rom-weaver/rom-weaver/commit/71f14e42cac1ffc71a70743bd9939ef493c0eb08))
* **webapp:** trim repeated privacy copy and decorative caps ([#1952](https://github.com/rom-weaver/rom-weaver/issues/1952)) ([4104720](https://github.com/rom-weaver/rom-weaver/commit/410472068811f6e7a591704415bf2d47dc8eb52a))

### Bug Fixes

* **save:** group a game's file profiles on one browse card ([#1969](https://github.com/rom-weaver/rom-weaver/issues/1969)) ([094e085](https://github.com/rom-weaver/rom-weaver/commit/094e08578c35b4c0b8d55e8b9cb70c285f2a4d0a))
* **save:** stop calling Japanese Gold and Silver saves Crystal, and enlarge touch targets ([#1961](https://github.com/rom-weaver/rom-weaver/issues/1961)) ([00a8c5b](https://github.com/rom-weaver/rom-weaver/commit/00a8c5b6e10b934818943dba60a0b9bc0f1e5dc6))
* **webapp:** boot-check FDS and BIOS games like Test ([#1964](https://github.com/rom-weaver/rom-weaver/issues/1964)) ([c961f0d](https://github.com/rom-weaver/rom-weaver/commit/c961f0d77f0e1e5bc376d99420a16848a49d04ba))

### Performance Improvements

* **webapp:** keep game browsing responsive in the save editor ([#1967](https://github.com/rom-weaver/rom-weaver/issues/1967)) ([bb4b4d3](https://github.com/rom-weaver/rom-weaver/commit/bb4b4d37df8c38e040475f635b7fc8074eeed42d))

### Documentation

* explain zcci files and 3ds to cci renaming ([#1944](https://github.com/rom-weaver/rom-weaver/issues/1944)) ([80c386a](https://github.com/rom-weaver/rom-weaver/commit/80c386a4e15cd9b67e7880f2746c5d6b4827a4d8))
* list every save editor game, add game guides ([#1977](https://github.com/rom-weaver/rom-weaver/issues/1977)) ([0af0fbb](https://github.com/rom-weaver/rom-weaver/commit/0af0fbb53d93889f7a4c8997036a4084ad9bc2b5))
* put the Nightly label inside its badge ([#1963](https://github.com/rom-weaver/rom-weaver/issues/1963)) ([37fac80](https://github.com/rom-weaver/rom-weaver/commit/37fac80a108237cb1d760488b41c091703a84b08))
* restore the comparison page intro ([#1960](https://github.com/rom-weaver/rom-weaver/issues/1960)) ([d68a5c4](https://github.com/rom-weaver/rom-weaver/commit/d68a5c48597d208394eddffe67126c60e9a0cfdc))
* retitle disc guides for convert searches ([#1959](https://github.com/rom-weaver/rom-weaver/issues/1959)) ([b138fa5](https://github.com/rom-weaver/rom-weaver/commit/b138fa5b6e9c240ce6ebed14da0e090f773b5dae))
* use GitHub-hosted CI badges ([#1962](https://github.com/rom-weaver/rom-weaver/issues/1962)) ([1199e89](https://github.com/rom-weaver/rom-weaver/commit/1199e894f22c89b908fc89912cff359bdf51bdd5))

### Dependencies

* bump knip from 6.51.1 to 6.53.0 in /packages/rom-weaver-webapp in the linting group ([#1971](https://github.com/rom-weaver/rom-weaver/issues/1971)) ([4a23576](https://github.com/rom-weaver/rom-weaver/commit/4a2357615eb529d9884f44681187d2a97ab9341e))
* bump lucide-react from 1.87.0 to 1.88.0 in /packages/rom-weaver-webapp in the other-webapp group ([#1973](https://github.com/rom-weaver/rom-weaver/issues/1973)) ([de6961e](https://github.com/rom-weaver/rom-weaver/commit/de6961ef788d2caed09bbfe6f6280939b41fec6f))
* bump taiki-e/install-action from 2.90.11 to 2.90.14 in the actions group across 1 directory ([#1948](https://github.com/rom-weaver/rom-weaver/issues/1948)) ([d6af82f](https://github.com/rom-weaver/rom-weaver/commit/d6af82f3caadb0c91c5ea61126a48eb124929564))
* bump the actions group across 3 directories with 2 updates ([#1974](https://github.com/rom-weaver/rom-weaver/issues/1974)) ([6d1f530](https://github.com/rom-weaver/rom-weaver/commit/6d1f530b26a84e9836bdbd6eed77ddb34a3df080))
* bump the build-toolchain group in /packages/rom-weaver-webapp with 2 updates ([#1945](https://github.com/rom-weaver/rom-weaver/issues/1945)) ([88bbc78](https://github.com/rom-weaver/rom-weaver/commit/88bbc7890c77de45bf198c8dec58670dd93ef04c))
* bump the linting group in /packages/rom-weaver-webapp with 4 updates ([#1947](https://github.com/rom-weaver/rom-weaver/issues/1947)) ([6a203f3](https://github.com/rom-weaver/rom-weaver/commit/6a203f39597351153ea16aec998bf2ce05573d25))
* bump the other-webapp group in /packages/rom-weaver-webapp with 4 updates ([#1949](https://github.com/rom-weaver/rom-weaver/issues/1949)) ([206648b](https://github.com/rom-weaver/rom-weaver/commit/206648bc75982d0483f56d514e6311c487ada460))
* bump the root-npm group with 2 updates ([#1970](https://github.com/rom-weaver/rom-weaver/issues/1970)) ([fb83d68](https://github.com/rom-weaver/rom-weaver/commit/fb83d68e21f76e951a9f6b38c6ff9c506649600e))
* bump the root-npm group with 4 updates ([#1946](https://github.com/rom-weaver/rom-weaver/issues/1946)) ([1d8537d](https://github.com/rom-weaver/rom-weaver/commit/1d8537d86caa8c542dc73b30f0fbf7e79e512817))
* bump the rust-dependencies group with 5 updates ([#1972](https://github.com/rom-weaver/rom-weaver/issues/1972)) ([9b795d1](https://github.com/rom-weaver/rom-weaver/commit/9b795d1e1af9f3dd92b3bbd06a0599b45735d7b9))
* bump the rust-dependencies group with 6 updates ([#1950](https://github.com/rom-weaver/rom-weaver/issues/1950)) ([cd9e290](https://github.com/rom-weaver/rom-weaver/commit/cd9e2908a21f094bffc89e1f9614204b07b6dfa2))

<details>
<summary>Internal</summary>

* cache emulator CLI builds, pin actions, bound jobs ([#1966](https://github.com/rom-weaver/rom-weaver/issues/1966)) ([18abe07](https://github.com/rom-weaver/rom-weaver/commit/18abe07ca7c2130806a0f4cc5fbb8ebc4a3bf6b4))
* **checksum:** kill surviving mutants and remove dead guards ([#1955](https://github.com/rom-weaver/rom-weaver/issues/1955)) ([1193bad](https://github.com/rom-weaver/rom-weaver/commit/1193badc798dedee863920ebe8d0340fbb0cf0d3))
* **core:** kill surviving mutants in selection, prompt, and cancel ([#1956](https://github.com/rom-weaver/rom-weaver/issues/1956)) ([89b7c52](https://github.com/rom-weaver/rom-weaver/commit/89b7c52cc8268678e02b6634c7418fab1be9c614))
* keep emulator check scratch out of cached target ([#1978](https://github.com/rom-weaver/rom-weaver/issues/1978)) ([08ebd68](https://github.com/rom-weaver/rom-weaver/commit/08ebd6878564b30078f6707338ca3fec1e08bb5c))
* **quality:** fix the weekly mutation and sanitizer failures ([#1939](https://github.com/rom-weaver/rom-weaver/issues/1939)) ([c1abdf9](https://github.com/rom-weaver/rom-weaver/commit/c1abdf93ca77f72d59589940d5daa19bbbae9eb5))
* **quality:** run the full mutation sweep every week ([#1940](https://github.com/rom-weaver/rom-weaver/issues/1940)) ([71f4322](https://github.com/rom-weaver/rom-weaver/commit/71f43227297b908163179018c79ea6721d031931))
* **quality:** stabilize mutation sweep shards and subset dispatches ([#1954](https://github.com/rom-weaver/rom-weaver/issues/1954)) ([6dfd75f](https://github.com/rom-weaver/rom-weaver/commit/6dfd75f3ec72759ce98ed08cffb796b6e3babc12))
* reuse the emulator runtime when its inputs are unchanged ([#1965](https://github.com/rom-weaver/rom-weaver/issues/1965)) ([6cbe614](https://github.com/rom-weaver/rom-weaver/commit/6cbe6143037fdc7d4b65a92c4d40eaaf17c178ed))
</details>
</details>

## [0.26.1](https://github.com/rom-weaver/rom-weaver/releases/tag/v0.26.1) (2026-12-04)

### Highlights

#### Improvements

* Offline install no longer sits at 99%, and its progress now follows real download time (#1926, #1932)
* Offline install resumes within seconds after the browser stops the service worker, instead of freezing for about 2 minutes ([#1934](https://github.com/rom-weaver/rom-weaver/issues/1934))
* Offline updates download faster, with fewer stalls between the docs and assets rounds and a concurrency picked from the HTTP version (#1933, #1930)
* Ask for a Ko-fi tip or a GitHub star after a successful run, and open a Support dialog with Ko-fi, GitHub Sponsors, and star links from the sidebar, header heart, phone menu, and Find result ([#1929](https://github.com/rom-weaver/rom-weaver/issues/1929))
* Keyboard focus returns to where it was after you close the support, update, or paused-game banner, and long Menu labels now wrap at 320 px ([#1931](https://github.com/rom-weaver/rom-weaver/issues/1931))

#### Fixes

* Identifying offline now works when an optional identify pack, such as Mobile - Zeebo or Sega - SG-1000, was never downloaded ([#1935](https://github.com/rom-weaver/rom-weaver/issues/1935))
* When an input holds several ROMs, a matched ROM now stays identified next to one that can't be identified offline, rather than every ROM showing as unavailable ([#1936](https://github.com/rom-weaver/rom-weaver/issues/1936))

#### Security

* Update `tar`, `glob`, and `terser` to clear open Dependabot alerts, and fix a regex that long whitespace runs could slow down ([#1927](https://github.com/rom-weaver/rom-weaver/issues/1927))

<details>
<summary>All changes</summary>

[Compare v0.26.0...v0.26.1](https://github.com/rom-weaver/rom-weaver/compare/v0.26.0...v0.26.1)

### User Experience

* offer a star or tip after a successful run ([#1929](https://github.com/rom-weaver/rom-weaver/issues/1929)) ([6442363](https://github.com/rom-weaver/rom-weaver/commit/6442363251972dcd9355d9cde717444820edcdb8))

### Bug Fixes

* **webapp:** identify offline without optional packs ([#1935](https://github.com/rom-weaver/rom-weaver/issues/1935)) ([0721ab4](https://github.com/rom-weaver/rom-weaver/commit/0721ab43f34fdd6022ac8ffe6199fe123ea557b3))
* **webapp:** pace offline install progress by download time and remaining work ([#1932](https://github.com/rom-weaver/rom-weaver/issues/1932)) ([1b1169a](https://github.com/rom-weaver/rom-weaver/commit/1b1169a6cd166adcae538fc82ab394daf2326f85))
* **webapp:** resume offline install soon after a worker stop ([#1934](https://github.com/rom-weaver/rom-weaver/issues/1934)) ([9cdc75d](https://github.com/rom-weaver/rom-weaver/commit/9cdc75dec262972e43f9990bf99b589c96c4d03a))
* **webapp:** show a matched ROM beside one that cannot be identified offline ([#1936](https://github.com/rom-weaver/rom-weaver/issues/1936)) ([3fb63eb](https://github.com/rom-weaver/rom-weaver/commit/3fb63ebfefef4b0732a82a11a247d9495469b06f))

### Security

* resolve open Dependabot and code-scanning alerts ([#1927](https://github.com/rom-weaver/rom-weaver/issues/1927)) ([b5a7100](https://github.com/rom-weaver/rom-weaver/commit/b5a7100e5543c34d4c637c5a8c8707da2a02ed81))

### Accessibility

* **webapp:** return focus from closed banners and fit Menu labels ([#1931](https://github.com/rom-weaver/rom-weaver/issues/1931)) ([d793846](https://github.com/rom-weaver/rom-weaver/commit/d79384693ee70f7820692602ad80ebfb8a64a0ae))

### Performance Improvements

* **webapp:** finish offline installs without stalling at 99% ([#1926](https://github.com/rom-weaver/rom-weaver/issues/1926)) ([cb0b82e](https://github.com/rom-weaver/rom-weaver/commit/cb0b82e65d0dfdb2ba2da2e13173f3672cfed204))
* **webapp:** pick offline download concurrency by HTTP version ([#1930](https://github.com/rom-weaver/rom-weaver/issues/1930)) ([e634582](https://github.com/rom-weaver/rom-weaver/commit/e6345829f79c46b5b63caf9e6b40099565620f64))
* **webapp:** stop cache reads stalling offline downloads ([#1933](https://github.com/rom-weaver/rom-weaver/issues/1933)) ([60ce4fd](https://github.com/rom-weaver/rom-weaver/commit/60ce4fd666c7dc9fb35cfb5aa15b74be57eb03c6))

### Documentation

* title README contents summary "Table of Contents" ([#1928](https://github.com/rom-weaver/rom-weaver/issues/1928)) ([ad97e55](https://github.com/rom-weaver/rom-weaver/commit/ad97e55cb5fd3ca8db8cdfa9b1e131fb95dae834))

### Dependencies

* bump the other-webapp group across 1 directory with 10 updates ([#1913](https://github.com/rom-weaver/rom-weaver/issues/1913)) ([9844147](https://github.com/rom-weaver/rom-weaver/commit/9844147983cf6577f2d3b1aeb5ee402d773c380d))

<details>
<summary>Internal</summary>

* **scripts:** extract into a directory per caller in the archive cache test ([#1937](https://github.com/rom-weaver/rom-weaver/issues/1937)) ([987b433](https://github.com/rom-weaver/rom-weaver/commit/987b433bfa6ed53588001e3b0c693830119fb4c0))
</details>
</details>

## [0.26.0](https://github.com/rom-weaver/rom-weaver/releases/tag/v0.26.0) (2026-12-02)

### Highlights

#### New features

* Make playlist is out of beta and downloads a ZIP with the `.m3u` playlist, discs, and rewritten sheets in every browser ([#1855](https://github.com/rom-weaver/rom-weaver/issues/1855))

#### Improvements

* Drop a game folder directly onto Make playlist to load its discs, and configure inputs and output with the same steps as Compress (#1919, #1923)
* Webapp updates apply automatically without a prompt, load pages faster from offline cache while checking the network, and download only changed files on new releases (#1845, #1846, #1833, #1834)
* Faster parallel compression and extraction on Linux musl CLI builds ([#1836](https://github.com/rom-weaver/rom-weaver/issues/1836))

#### Fixes

* Compress GameCube and Wii playlist discs to RVZ instead of CHD so Dolphin can load them ([#1907](https://github.com/rom-weaver/rom-weaver/issues/1907))
* Copy PlayStation LibCrypt `.sbi` files alongside playlist discs ([#1885](https://github.com/rom-weaver/rom-weaver/issues/1885))
* Rewrite `.gdi` and `.cue` disc sheets with the rebuilt raw track size when applying Dreamcast DCP patches in the CLI and webapp (#1901, #1905)
* Save multi-file Extract ZIPs with a separate Download button so installed iOS web apps do not lose the share-sheet tap during long writes ([#1898](https://github.com/rom-weaver/rom-weaver/issues/1898))
* Allow compressing playlist discs to CHD in the browser and honor the Settings thread count (#1897, #1899, #1903)
* Report GD-ROM as the disc format when probing CHGD CHD images ([#1886](https://github.com/rom-weaver/rom-weaver/issues/1886))
* Serve uncompressed identify assets to browsers without Brotli support on static hosts and Docker (#1852, #1853)

#### Security

* Update TLS certificate verification (`rustls-webpki` 0.103.17) to fix RUSTSEC-2026-0382 ([#1879](https://github.com/rom-weaver/rom-weaver/issues/1879))

### ⚠ BREAKING CHANGES

* **webapp:** ship a self-hosting zip ([#1851](https://github.com/rom-weaver/rom-weaver/issues/1851))

<details>
<summary>All changes</summary>

[Compare v0.25.1...v0.26.0](https://github.com/rom-weaver/rom-weaver/compare/v0.25.1...v0.26.0)

### Features

* **webapp:** download playlist as ZIP, end beta ([#1855](https://github.com/rom-weaver/rom-weaver/issues/1855)) ([4fc9638](https://github.com/rom-weaver/rom-weaver/commit/4fc96386170c2d131c23fb2cd5a72114c4ee35c8))

### User Experience

* **webapp:** apply updates without a prompt, load pages from the network first ([#1845](https://github.com/rom-weaver/rom-weaver/issues/1845)) ([f4c1eb3](https://github.com/rom-weaver/rom-weaver/commit/f4c1eb3cee3864d272ed51eb974fd4e5845a77c1))
* **webapp:** open playlist folders by dropping them ([#1919](https://github.com/rom-weaver/rom-weaver/issues/1919)) ([0f4a4d3](https://github.com/rom-weaver/rom-weaver/commit/0f4a4d31a246c5c74dd3a4bc939ddef68b45a674))
* **webapp:** race page loads, reload hidden idle tabs, and mark news with a dot ([#1846](https://github.com/rom-weaver/rom-weaver/issues/1846)) ([4aa858e](https://github.com/rom-weaver/rom-weaver/commit/4aa858e776874993f7aa73298bc5391ba4e9d93b))
* **webapp:** rebuild Make playlist on the shared workflow steps ([#1923](https://github.com/rom-weaver/rom-weaver/issues/1923)) ([33a2c3d](https://github.com/rom-weaver/rom-weaver/commit/33a2c3dfd5c6dcb26eb82af0103d108a3c35ef0a))

### Bug Fixes

* **chd:** report GD-ROM as the disc format of a CHGD CHD ([#1886](https://github.com/rom-weaver/rom-weaver/issues/1886)) ([2d388cd](https://github.com/rom-weaver/rom-weaver/commit/2d388cd3c5699a48fa837ec99cb1a4fb293caf07))
* **cli:** compress GameCube and Wii playlist discs to RVZ ([#1907](https://github.com/rom-weaver/rom-weaver/issues/1907)) ([a18a1a7](https://github.com/rom-weaver/rom-weaver/commit/a18a1a72272c2be3c2a555809e922eb55bc473d3))
* **cli:** copy LibCrypt .sbi files with playlist discs ([#1885](https://github.com/rom-weaver/rom-weaver/issues/1885)) ([a98749f](https://github.com/rom-weaver/rom-weaver/commit/a98749f0e8f352ae629541cb39345bc13cf8cfd6))
* **cli:** explain GDI track offsets in DCP apply ([#1896](https://github.com/rom-weaver/rom-weaver/issues/1896)) ([c510f44](https://github.com/rom-weaver/rom-weaver/commit/c510f44bde42414ded867d673235c0e8426b5a36))
* **cli:** make disc sheets match the rebuilt DCP track ([#1901](https://github.com/rom-weaver/rom-weaver/issues/1901)) ([9d9de7b](https://github.com/rom-weaver/rom-weaver/commit/9d9de7b924c09cebf177d2b3db653f0f8cb340b9))
* **docker:** honor rejected encodings ([#1853](https://github.com/rom-weaver/rom-weaver/issues/1853)) ([a337d1e](https://github.com/rom-weaver/rom-weaver/commit/a337d1ea62df82eba6c13939ce3630fc5737530e))
* give the playlist command a thread budget ([#1897](https://github.com/rom-weaver/rom-weaver/issues/1897)) ([d6bf9cb](https://github.com/rom-weaver/rom-weaver/commit/d6bf9cb28ed7521964e51aebb252938c148a6949))
* **webapp:** apply the thread setting to playlist CHD writes ([#1899](https://github.com/rom-weaver/rom-weaver/issues/1899)) ([9acca63](https://github.com/rom-weaver/rom-weaver/commit/9acca6392ff87a6d9fc2a556f6b9a4c47b5c8ca1))
* **webapp:** declare the raw track size in the rebuilt DCP sheet ([#1905](https://github.com/rom-weaver/rom-weaver/issues/1905)) ([f4f58b1](https://github.com/rom-weaver/rom-weaver/commit/f4f58b1b9479e9565607d3995f6728f51f7eea51))
* **webapp:** fix playlist ZIP progress and save ([#1894](https://github.com/rom-weaver/rom-weaver/issues/1894)) ([04de3fc](https://github.com/rom-weaver/rom-weaver/commit/04de3fc965fe797094eb27804f137caf9d04eb19))
* **webapp:** keep Identify drawer names in original case ([#1924](https://github.com/rom-weaver/rom-weaver/issues/1924)) ([d3a7b46](https://github.com/rom-weaver/rom-weaver/commit/d3a7b46c5623106dc446acde97194547a036d6fc))
* **webapp:** keep Opening animation glyphs inside narrow viewports ([#1883](https://github.com/rom-weaver/rom-weaver/issues/1883)) ([44c8222](https://github.com/rom-weaver/rom-weaver/commit/44c8222868bf6ee4c61863714cc38850e2d02189))
* **webapp:** keep OPFS controls reachable in short windows ([#1884](https://github.com/rom-weaver/rom-weaver/issues/1884)) ([88ed605](https://github.com/rom-weaver/rom-weaver/commit/88ed605bb60a46d09fec50f492377257ed1ec40f))
* **webapp:** keep retained weave files after parse cleanup ([#1887](https://github.com/rom-weaver/rom-weaver/issues/1887)) ([5738e51](https://github.com/rom-weaver/rom-weaver/commit/5738e51cd141fd5628977a55bb26d9b3c0b28bbf))
* **webapp:** keep weave files the workflow owns ([#1889](https://github.com/rom-weaver/rom-weaver/issues/1889)) ([947da42](https://github.com/rom-weaver/rom-weaver/commit/947da42ed72406fa89facc8138c0fa9592bb3407))
* **webapp:** release the last removed Apply patch ([#1892](https://github.com/rom-weaver/rom-weaver/issues/1892)) ([0567f8e](https://github.com/rom-weaver/rom-weaver/commit/0567f8e93b80b53f2fbe89d00609c74985f51963))
* **webapp:** reserve the thread budget for every playlist write ([#1903](https://github.com/rom-weaver/rom-weaver/issues/1903)) ([026489c](https://github.com/rom-weaver/rom-weaver/commit/026489c6636e3f3ed53e121e543a9e0963fb9b67))
* **webapp:** save the Extract ZIP with a separate download tap ([#1898](https://github.com/rom-weaver/rom-weaver/issues/1898)) ([b752bdb](https://github.com/rom-weaver/rom-weaver/commit/b752bdb488850e838d184087772f7912c4facd6f))
* **webapp:** serve raw identify assets ([#1852](https://github.com/rom-weaver/rom-weaver/issues/1852)) ([dafe383](https://github.com/rom-weaver/rom-weaver/commit/dafe383bf46ff83895a1b2986336a52cd8f865ac))
* **webapp:** stop duplicate pages from being indexed and add guide links ([#1848](https://github.com/rom-weaver/rom-weaver/issues/1848)) ([3a159d3](https://github.com/rom-weaver/rom-weaver/commit/3a159d3441e4d50708ce838fb10254a6e66d0b7d))
* **webapp:** stop edge caching raw assets ([#1856](https://github.com/rom-weaver/rom-weaver/issues/1856)) ([311b109](https://github.com/rom-weaver/rom-weaver/commit/311b1094961c4a50ee0df94dd14e9432d64b7c33))
* **webapp:** wrap hero help links in long locales ([#1850](https://github.com/rom-weaver/rom-weaver/issues/1850)) ([0b6776a](https://github.com/rom-weaver/rom-weaver/commit/0b6776afa728bd6fc0dff044c6a9f4827d87c618))

### Security

* **deps:** update rustls-webpki to 0.103.17 ([#1879](https://github.com/rom-weaver/rom-weaver/issues/1879)) ([ed7fac4](https://github.com/rom-weaver/rom-weaver/commit/ed7fac45949cca934060b41947a6556d8f10ca49))

### Localization

* **webapp:** localize the ghost step label ([#1882](https://github.com/rom-weaver/rom-weaver/issues/1882)) ([c30b0ab](https://github.com/rom-weaver/rom-weaver/commit/c30b0ab6f046b112cdc6e0ff975a8ce6c7838065))

### Performance Improvements

* **cli:** use mimalloc on musl builds ([#1836](https://github.com/rom-weaver/rom-weaver/issues/1836)) ([552dc3a](https://github.com/rom-weaver/rom-weaver/commit/552dc3a989b216c376499b44aa1fca224e7d3ced))
* **wasm:** keep module bytes on version bumps ([#1834](https://github.com/rom-weaver/rom-weaver/issues/1834)) ([f5aaeab](https://github.com/rom-weaver/rom-weaver/commit/f5aaeaba2e52e27ba552b00c4616b3fadf6c18fe))
* **webapp:** download only changed files on release updates ([#1833](https://github.com/rom-weaver/rom-weaver/issues/1833)) ([09183bd](https://github.com/rom-weaver/rom-weaver/commit/09183bdd0d62aed0bc37a92960bc79a05affa1d1))

### Documentation

* align guides and references with current CLI, webapp, and CI behavior ([#1849](https://github.com/rom-weaver/rom-weaver/issues/1849)) ([56da132](https://github.com/rom-weaver/rom-weaver/commit/56da132edaacc765208c2201a8b9cc92881595bc))
* fix the rustdoc warnings in cargo doc ([#1895](https://github.com/rom-weaver/rom-weaver/issues/1895)) ([01da484](https://github.com/rom-weaver/rom-weaver/commit/01da48447f3af94adc69c97a5c19d3bdaeb9beb1))

### Dependencies

* bump @types/react from 19.3.0 to 19.3.3 in /packages/rom-weaver-webapp in the react group ([#1908](https://github.com/rom-weaver/rom-weaver/issues/1908)) ([2ae2ec7](https://github.com/rom-weaver/rom-weaver/commit/2ae2ec796117173a43b85294cad8b65f9e785866))
* bump cross-spawn from 7.0.6 to 7.1.2 in /packages/rom-weaver-webapp ([#1921](https://github.com/rom-weaver/rom-weaver/issues/1921)) ([2071d24](https://github.com/rom-weaver/rom-weaver/commit/2071d24f056e5db81d4f2fb155df9ae89b48b988))
* bump lzma-rust2 from 0.25.0 to 0.26.0 ([#1915](https://github.com/rom-weaver/rom-weaver/issues/1915)) ([a6a335b](https://github.com/rom-weaver/rom-weaver/commit/a6a335b266b7f952d25a21c602aa6a1260ddd050))
* bump minimatch from 11.0.5 to 11.0.10 in /packages/rom-weaver-webapp ([#1920](https://github.com/rom-weaver/rom-weaver/issues/1920)) ([59d2d9a](https://github.com/rom-weaver/rom-weaver/commit/59d2d9a168fa2857715d0b90e8cb2e3b132355e2))
* bump oxlint-tsgolint to 7.0.2008 ([#1918](https://github.com/rom-weaver/rom-weaver/issues/1918)) ([2a95e5d](https://github.com/rom-weaver/rom-weaver/commit/2a95e5dbbceaec9ffa812d0fd301f67db2f66251))
* bump taiki-e/install-action from 2.90.3 to 2.90.6 in the actions group ([#1842](https://github.com/rom-weaver/rom-weaver/issues/1842)) ([81e73e8](https://github.com/rom-weaver/rom-weaver/commit/81e73e82158fd26a995ee5f92072a22ba28d5ad7))
* bump taiki-e/install-action from 2.90.6 to 2.90.11 in the actions group ([#1912](https://github.com/rom-weaver/rom-weaver/issues/1912)) ([bf8f43e](https://github.com/rom-weaver/rom-weaver/commit/bf8f43eeba3d1e3ce3d5c4428f3dfd310b2ab03a))
* bump the build-toolchain group in /packages/rom-weaver-webapp with 4 updates ([#1840](https://github.com/rom-weaver/rom-weaver/issues/1840)) ([639a04c](https://github.com/rom-weaver/rom-weaver/commit/639a04cc43dd5b658271c69d412e6fe5f436ce85))
* bump the build-toolchain group in /packages/rom-weaver-webapp with 5 updates ([#1910](https://github.com/rom-weaver/rom-weaver/issues/1910)) ([281d92f](https://github.com/rom-weaver/rom-weaver/commit/281d92f91d9fcb436e850298a314445c995bbbff))
* bump the linting group in /packages/rom-weaver-webapp with 4 updates ([#1841](https://github.com/rom-weaver/rom-weaver/issues/1841)) ([f09ad82](https://github.com/rom-weaver/rom-weaver/commit/f09ad8258236d286ff077c6eb00a8841eafb7689))
* bump the linting group in /packages/rom-weaver-webapp with 4 updates ([#1911](https://github.com/rom-weaver/rom-weaver/issues/1911)) ([eee1608](https://github.com/rom-weaver/rom-weaver/commit/eee160890c53441554aac35094ed1b7ac4d34118))
* bump the root-npm group with 2 updates ([#1839](https://github.com/rom-weaver/rom-weaver/issues/1839)) ([8b4691f](https://github.com/rom-weaver/rom-weaver/commit/8b4691f222b1bbe1a6f66d44cd028fb1ff746e84))
* bump the root-npm group with 3 updates ([#1909](https://github.com/rom-weaver/rom-weaver/issues/1909)) ([d854493](https://github.com/rom-weaver/rom-weaver/commit/d8544936152f05c08ad993971a62e6d654f8a977))
* bump the rust-dependencies group with 7 updates ([#1843](https://github.com/rom-weaver/rom-weaver/issues/1843)) ([cda5d17](https://github.com/rom-weaver/rom-weaver/commit/cda5d17ab6f77e64d54517a1b80ae205f9c0a343))
* bump the rust-dependencies group with 8 updates ([#1914](https://github.com/rom-weaver/rom-weaver/issues/1914)) ([400e877](https://github.com/rom-weaver/rom-weaver/commit/400e877f7acc007c191c99548e47927c5d0a85a2))
* **webapp:** update zod to 4.6.7 ([#1880](https://github.com/rom-weaver/rom-weaver/issues/1880)) ([d013ce0](https://github.com/rom-weaver/rom-weaver/commit/d013ce0f85d3cd01b13a07fe617bad16f47fa312))

<details>
<summary>Internal</summary>

* **containers:** use the chdman LZMA level in the default codec ([#1900](https://github.com/rom-weaver/rom-weaver/issues/1900)) ([4160f3a](https://github.com/rom-weaver/rom-weaver/commit/4160f3a6c01e74ce67f64bec457392654372c9f9))
* **docker:** compile dependencies in their own layer ([#1812](https://github.com/rom-weaver/rom-weaver/issues/1812)) ([6da9e1f](https://github.com/rom-weaver/rom-weaver/commit/6da9e1f2ca378e4455cb183bbb059abfea2ad56e))
* **docker:** find the entry asset when its hash contains a dash ([#1916](https://github.com/rom-weaver/rom-weaver/issues/1916)) ([057f4b8](https://github.com/rom-weaver/rom-weaver/commit/057f4b8c56ce0aea47e31454a7d6192700a67d52))
* **webapp:** ship a self-hosting zip ([#1851](https://github.com/rom-weaver/rom-weaver/issues/1851)) ([123c6cc](https://github.com/rom-weaver/rom-weaver/commit/123c6cc19254a1684de1fb186c58b59cb0f80840))
* **webapp:** stop replaced hover transitions failing animation waits ([#1904](https://github.com/rom-weaver/rom-weaver/issues/1904)) ([0bd3b04](https://github.com/rom-weaver/rom-weaver/commit/0bd3b040e40cab4c4ed75e5709ba4442b038556b))
* **webapp:** stop shell test navigating to example.com ([#1881](https://github.com/rom-weaver/rom-weaver/issues/1881)) ([15b6071](https://github.com/rom-weaver/rom-weaver/commit/15b6071fefca661247c0fb0bc2c5403cc26353f2))
* **webapp:** wait for the open Settings dialog before measuring toggles ([#1906](https://github.com/rom-weaver/rom-weaver/issues/1906)) ([f5321c0](https://github.com/rom-weaver/rom-weaver/commit/f5321c06dfbf0badd461ad6cc64345ff7dc1f824))
* **webapp:** wait for the page drop listeners in WebKit tests ([#1902](https://github.com/rom-weaver/rom-weaver/issues/1902)) ([c978370](https://github.com/rom-weaver/rom-weaver/commit/c97837033b7469e386678d48625deece3a623ac8))
</details>
</details>

## [0.25.1](https://github.com/rom-weaver/rom-weaver/releases/tag/v0.25.1) (2026-11-19)

<details>
<summary>All changes</summary>

[Compare v0.25.0...v0.25.1](https://github.com/rom-weaver/rom-weaver/compare/v0.25.0...v0.25.1)

### Documentation

* retarget three guides at the searches they miss ([#1830](https://github.com/rom-weaver/rom-weaver/issues/1830)) ([ed638ec](https://github.com/rom-weaver/rom-weaver/commit/ed638ecfbdc5574df629de956668c768bf165540))
</details>

## [0.25.0](https://github.com/rom-weaver/rom-weaver/releases/tag/v0.25.0) (2026-11-19)

### Highlights

#### New features

* Edit saves for 17 more games in Save Editor (still in beta), including Mystical Ninja 2, Fire Emblem: The Blazing Blade, Azure Dreams, Castlevania: Portrait of Ruin, and several Nintendo 64 and PlayStation titles (#1680, #1683, #1681, #1679, #1677)
* Edit more fields in Save Editor (still in beta) for 22 Game Boy, SNES, and Nintendo 64 games (#1685, #1686, #1687)
* Make a multi-disc game's `.m3u` playlist in Make playlist (still in beta, turn it on with Enable beta tools in Settings), and in Chrome or Edge save it into the opened folder or rename the discs in place (#1713, #1828)

#### Improvements

* Extracting archives with many files in the browser makes fewer file round trips and moves staged files in place, so it runs faster (#1779, #1786, #1793)
* Applying patches is faster because patch output streams straight to the file, and parallel apply in the browser no longer fails with "No such file or directory" ([#1743](https://github.com/rom-weaver/rom-weaver/issues/1743))
* The CLI now follows command-line conventions for errors and flags, confirms `-o` writes, and wraps help text (#1725, #1728)
* Patch formats now apply and create patches the way each format's reference tool does, including BDF/BSDIFF40, IPS32, and EBP ([#1724](https://github.com/rom-weaver/rom-weaver/issues/1724))
* Settings are denser and easier to scan, and the Create page's source selector sits above uploads as underlined tabs (#1802, #1697)
* Each tool page has a "How it works" introduction ([#1717](https://github.com/rom-weaver/rom-weaver/issues/1717))
* Handle the `trim.unsupported_input` failure that `rom-weaver trim` now returns for a single input with nothing to trim, where it used to exit 0 ([#1727](https://github.com/rom-weaver/rom-weaver/issues/1727))

#### Fixes

* A save that already breaks an edit rule, such as health above capacity, can now be edited to repair it instead of refusing every edit in Save Editor (still in beta) ([#1696](https://github.com/rom-weaver/rom-weaver/issues/1696))
* Fixed wrong checksum and item offset in the Chrono Trigger save editor and wrong field offsets in the Oracle of Seasons save editor (#1695, #1684)
* The CLI patch `--threads` option no longer starts thousands of threads that stall the machine ([#1747](https://github.com/rom-weaver/rom-weaver/issues/1747))
* Patch dry runs now refuse an output file that already exists and check archive output paths (#1746, #1745)
* Storage-full and out-of-memory failures in the browser show recovery controls and a translated message, including in the emulator view (#1753, #1712, #1708)
* Cached OPFS mounts and leftover extract staging folders no longer cause stale or leftover files in the browser (#1792, #1789)
* The browser app's offline and subpath routes and Docker-served pages now load correctly instead of returning the app shell or a 404 (#1703, #1692, #1688, #1676)

#### Security

* Updated a vulnerable minimatch dependency in the webapp ([#1739](https://github.com/rom-weaver/rom-weaver/issues/1739))

### ⚠ BREAKING CHANGES

* **cli:** fail trim on a lone unsupported input ([#1727](https://github.com/rom-weaver/rom-weaver/issues/1727))

<details>
<summary>All changes</summary>

[Compare v0.24.0...v0.25.0](https://github.com/rom-weaver/rom-weaver/compare/v0.24.0...v0.25.0)

### Features

* **save:** add fields to eight Game Boy save editors ([#1685](https://github.com/rom-weaver/rom-weaver/issues/1685)) ([db4c7d3](https://github.com/rom-weaver/rom-weaver/commit/db4c7d34089de579c184d9bdaaa25526966c95d1))
* **save:** add fields to seven Nintendo 64 save editors ([#1687](https://github.com/rom-weaver/rom-weaver/issues/1687)) ([b5d5382](https://github.com/rom-weaver/rom-weaver/commit/b5d5382a1c86f5fd4252da66442ac8869de6d608))
* **save:** add fields to seven SNES save editors ([#1686](https://github.com/rom-weaver/rom-weaver/issues/1686)) ([261e7ce](https://github.com/rom-weaver/rom-weaver/commit/261e7ce911e1884c9ed24e3b6462a0366a691cc8))
* **save:** add five PlayStation RPG save editors ([#1677](https://github.com/rom-weaver/rom-weaver/issues/1677)) ([7103923](https://github.com/rom-weaver/rom-weaver/commit/7103923737832c75dc7bcb8300d4705b0db8f56c))
* **save:** add four Nintendo 64 save editors ([#1679](https://github.com/rom-weaver/rom-weaver/issues/1679)) ([478b334](https://github.com/rom-weaver/rom-weaver/commit/478b3342270780122ff894d157e3d8e192ab1d8f))
* **save:** add four PlayStation action save editors ([#1681](https://github.com/rom-weaver/rom-weaver/issues/1681)) ([3161183](https://github.com/rom-weaver/rom-weaver/commit/3161183b65327bb5fb9fa088187f4e49180c8af8))
* **save:** add Mystical Ninja 2 save editor ([#1680](https://github.com/rom-weaver/rom-weaver/issues/1680)) ([21d76fa](https://github.com/rom-weaver/rom-weaver/commit/21d76face252e6df64aaf13f847ea64743db2ac5))
* **save:** add three handheld game save editors ([#1683](https://github.com/rom-weaver/rom-weaver/issues/1683)) ([36b7d20](https://github.com/rom-weaver/rom-weaver/commit/36b7d2085e959a0e3966a9c60e58845ef095c6b3))
* **webapp:** make disc playlists in the browser ([#1713](https://github.com/rom-weaver/rom-weaver/issues/1713)) ([546af60](https://github.com/rom-weaver/rom-weaver/commit/546af60c441adffcd211dbfb2db04b3d8163125f))

### User Experience

* **cli:** accept ingest FILE, clearer prompt and dry run ([#1723](https://github.com/rom-weaver/rom-weaver/issues/1723)) ([588bb46](https://github.com/rom-weaver/rom-weaver/commit/588bb460565b03620c819bdd57483783eedb5289))
* **cli:** confirm -o writes, wrap help, drop error prefix ([#1728](https://github.com/rom-weaver/rom-weaver/issues/1728)) ([4650c2c](https://github.com/rom-weaver/rom-weaver/commit/4650c2c02a695ec7b0bfc0cdf33b2a9187c0ffae))
* **cli:** fail trim on a lone unsupported input ([#1727](https://github.com/rom-weaver/rom-weaver/issues/1727)) ([eee0c91](https://github.com/rom-weaver/rom-weaver/commit/eee0c91c2a29b99e956f164201cffe85b3db2e70))
* **webapp:** add an introduction to each tool page ([#1717](https://github.com/rom-weaver/rom-weaver/issues/1717)) ([9034899](https://github.com/rom-weaver/rom-weaver/commit/903489909700f723e73c70c643f9cd3917e4e2f9))
* **webapp:** close both update banners with one dismissal ([#1722](https://github.com/rom-weaver/rom-weaver/issues/1722)) ([87bc630](https://github.com/rom-weaver/rom-weaver/commit/87bc6305b39e6cd3d396f16b497e5bf5e7727acb))
* **webapp:** drop the Checked and Verified chips ([#1764](https://github.com/rom-weaver/rom-weaver/issues/1764)) ([009404a](https://github.com/rom-weaver/rom-weaver/commit/009404ac905bac01274aecfd54919119b71a0f97))
* **webapp:** make settings denser and clearer ([#1802](https://github.com/rom-weaver/rom-weaver/issues/1802)) ([2d3d2d2](https://github.com/rom-weaver/rom-weaver/commit/2d3d2d23e69a05ac4401ef2c8ed370060c61cba7))
* **webapp:** play the update nudge once per page load ([#1721](https://github.com/rom-weaver/rom-weaver/issues/1721)) ([1e3252a](https://github.com/rom-weaver/rom-weaver/commit/1e3252ac116f24f1de8331cb861543740b1fb037))
* **webapp:** put Make playlist behind beta tools ([#1828](https://github.com/rom-weaver/rom-weaver/issues/1828)) ([fe36828](https://github.com/rom-weaver/rom-weaver/commit/fe36828a0445d22f60483568a746e1c170b2ddc3))
* **webapp:** replace segmented controls with underlined tabs ([#1697](https://github.com/rom-weaver/rom-weaver/issues/1697)) ([0f0c9e6](https://github.com/rom-weaver/rom-weaver/commit/0f0c9e62c2aa18042771bf67034400c324214682))
* **webapp:** roll docs nav over the tool rail on desktop ([#1720](https://github.com/rom-weaver/rom-weaver/issues/1720)) ([d028562](https://github.com/rom-weaver/rom-weaver/commit/d0285622cf556438bede2e561200d7c6d0f0458a))
* **webapp:** show check basis in the check mark ([#1765](https://github.com/rom-weaver/rom-weaver/issues/1765)) ([8343e07](https://github.com/rom-weaver/rom-weaver/commit/8343e072f522f3aba6fa3f93bf90934afd11a6b3))
* **webapp:** show reading veil for picks and drops ([#1675](https://github.com/rom-weaver/rom-weaver/issues/1675)) ([83e580d](https://github.com/rom-weaver/rom-weaver/commit/83e580da0f50bf28e4427f7ae61a47a75f162b0a))
* **webapp:** update banner copy and fix typos ([#1760](https://github.com/rom-weaver/rom-weaver/issues/1760)) ([452f6d6](https://github.com/rom-weaver/rom-weaver/commit/452f6d6259672190222cdd210010fb4ef042282a))

### Bug Fixes

* **chd:** keep storage and memory error codes ([#1712](https://github.com/rom-weaver/rom-weaver/issues/1712)) ([180af60](https://github.com/rom-weaver/rom-weaver/commit/180af6023aa61697eeccacb09ad7e00e281074f9))
* **chd:** keep storage-full code on CHD writes ([#1708](https://github.com/rom-weaver/rom-weaver/issues/1708)) ([bc04092](https://github.com/rom-weaver/rom-weaver/commit/bc04092b751c300c19c6498e85779033ddcbd708))
* **cli:** check archive no-extract output in apply dry run ([#1745](https://github.com/rom-weaver/rom-weaver/issues/1745)) ([52fc586](https://github.com/rom-weaver/rom-weaver/commit/52fc586a7f634860651f4df6114fc92e123c790a))
* **cli:** follow command-line conventions for errors and flags ([#1725](https://github.com/rom-weaver/rom-weaver/issues/1725)) ([f07cf5e](https://github.com/rom-weaver/rom-weaver/commit/f07cf5e8c73c298b1ae3b5c38460463f33a3c0dc))
* **cli:** refuse existing output in apply dry run ([#1746](https://github.com/rom-weaver/rom-weaver/issues/1746)) ([3206e3d](https://github.com/rom-weaver/rom-weaver/commit/3206e3dbe40a398e610703aab056b0dc2e40e575))
* **cli:** reject non-3DS z3ds, warn on equal ROMs ([#1726](https://github.com/rom-weaver/rom-weaver/issues/1726)) ([9d3181d](https://github.com/rom-weaver/rom-weaver/commit/9d3181d9991f8e6614ff3852671a1a60e447cf7e))
* **cli:** restore piped -h next-line layout ([#1752](https://github.com/rom-weaver/rom-weaver/issues/1752)) ([d529d83](https://github.com/rom-weaver/rom-weaver/commit/d529d830cc4d0d6baa930ac09b2d94f49afb04bd))
* **core:** start only threads the work can use ([#1747](https://github.com/rom-weaver/rom-weaver/issues/1747)) ([fdc040c](https://github.com/rom-weaver/rom-weaver/commit/fdc040cb2a9ef1d9d777e2e51d5e2a1f2e1fd4a5))
* keep error codes for dcp and hdiff errors ([#1706](https://github.com/rom-weaver/rom-weaver/issues/1706)) ([b7ed68b](https://github.com/rom-weaver/rom-weaver/commit/b7ed68ba0d126e6a20553d6d5c733b7069fe7f26))
* **patches:** match each patch format's reference tool ([#1724](https://github.com/rom-weaver/rom-weaver/issues/1724)) ([b21c573](https://github.com/rom-weaver/rom-weaver/commit/b21c573da3edb33b63cff85cb59d05cfb19b3126))
* **save:** correct Oracle of Seasons field offsets ([#1684](https://github.com/rom-weaver/rom-weaver/issues/1684)) ([eacc5bd](https://github.com/rom-weaver/rom-weaver/commit/eacc5bd0dc8ea76a0beb5983c7e74b19fbfe3107))
* **save:** let edits repair saves that already break an edit rule ([#1696](https://github.com/rom-weaver/rom-weaver/issues/1696)) ([eede1c6](https://github.com/rom-weaver/rom-weaver/commit/eede1c6b961030e95bfefb4c3eb31fc03c94c1dc))
* **save:** match Chrono Trigger's checksum and first-item offset ([#1695](https://github.com/rom-weaver/rom-weaver/issues/1695)) ([48616dc](https://github.com/rom-weaver/rom-weaver/commit/48616dc4db362fe12a813adab6529790a8ef2f01))
* **webapp:** answer a bare route in the preview as Pages does ([#1716](https://github.com/rom-weaver/rom-weaver/issues/1716)) ([762f893](https://github.com/rom-weaver/rom-weaver/commit/762f893e4bde27951342095c40eac5d6cd846cae))
* **webapp:** answer missing Docker paths with 404, not the app shell ([#1692](https://github.com/rom-weaver/rom-weaver/issues/1692)) ([7635e70](https://github.com/rom-weaver/rom-weaver/commit/7635e70d54ba6eef19e7a103fe4e01423c42655d))
* **webapp:** ask again for archive entry per create mode ([#1705](https://github.com/rom-weaver/rom-weaver/issues/1705)) ([3ea7b3e](https://github.com/rom-weaver/rom-weaver/commit/3ea7b3e339d093c55a6c0a732421d2962489a012))
* **webapp:** fix offline 404 and route lookups under a sub-path ([#1703](https://github.com/rom-weaver/rom-weaver/issues/1703)) ([1d5fdfc](https://github.com/rom-weaver/rom-weaver/commit/1d5fdfc80f1366490fced10da20d6983e27be558))
* **webapp:** fix subpath docs and Docker cache ([#1688](https://github.com/rom-weaver/rom-weaver/issues/1688)) ([2225421](https://github.com/rom-weaver/rom-weaver/commit/222542122a4c980664db4cf94d64f086847a47b8))
* **webapp:** keep dropdown arrow off target select text ([#1766](https://github.com/rom-weaver/rom-weaver/issues/1766)) ([b50a337](https://github.com/rom-weaver/rom-weaver/commit/b50a337ae34c168491a8783761340f43e72f1a21))
* **webapp:** keep Files drawer chips on one line so extract time shows ([#1762](https://github.com/rom-weaver/rom-weaver/issues/1762)) ([ebd3d45](https://github.com/rom-weaver/rom-weaver/commit/ebd3d45b6e6ccd6edcd19e5cc33bd4daa138374a))
* **webapp:** keep Swap clickable in Create tour ([#1709](https://github.com/rom-weaver/rom-weaver/issues/1709)) ([22bb40b](https://github.com/rom-weaver/rom-weaver/commit/22bb40b61391a797cabe7aaaf19b1fe801c55f39))
* **webapp:** open ppf-undo.html and tools.html ([#1715](https://github.com/rom-weaver/rom-weaver/issues/1715)) ([a4bfb50](https://github.com/rom-weaver/rom-weaver/commit/a4bfb50b809a112b9c32e8a06bb5442598f234a7))
* **webapp:** rebuild a cached OPFS mount after a run creates outputs ([#1792](https://github.com/rom-weaver/rom-weaver/issues/1792)) ([c8d2dcc](https://github.com/rom-weaver/rom-weaver/commit/c8d2dcc6f0f7e858e22ee75cfca1196d182542c5))
* **webapp:** remove the extract staging directory from OPFS ([#1789](https://github.com/rom-weaver/rom-weaver/issues/1789)) ([aa2ba47](https://github.com/rom-weaver/rom-weaver/commit/aa2ba476a44c38128db069ba1fc5445a278c7634))
* **webapp:** repair settings help and targets ([#1744](https://github.com/rom-weaver/rom-weaver/issues/1744)) ([997c3e7](https://github.com/rom-weaver/rom-weaver/commit/997c3e79caf48e0c0d3a99c58d6fdde6bd8ae602))
* **webapp:** rerun a cut-short guide reveal scroll ([#1710](https://github.com/rom-weaver/rom-weaver/issues/1710)) ([9bddaae](https://github.com/rom-weaver/rom-weaver/commit/9bddaae8dc0cb44b89b71ad3392b14173a2b0da9))
* **webapp:** resolve the app base once, not from the path ([#1711](https://github.com/rom-weaver/rom-weaver/issues/1711)) ([9b208bf](https://github.com/rom-weaver/rom-weaver/commit/9b208bf92627f2ae5720382586ccf809ee899da0))
* **webapp:** restore phone OPFS refresh target ([#1701](https://github.com/rom-weaver/rom-weaver/issues/1701)) ([793795a](https://github.com/rom-weaver/rom-weaver/commit/793795a5e84b0d83f5c7ccb0bc4daaeb9acd6b99))
* **webapp:** reuse extracted ROM across create modes ([#1693](https://github.com/rom-weaver/rom-weaver/issues/1693)) ([a7746fa](https://github.com/rom-weaver/rom-weaver/commit/a7746fa3ccefe690db4c9efc64afa3fc2f548330))
* **webapp:** send no-store on preview 404s ([#1704](https://github.com/rom-weaver/rom-weaver/issues/1704)) ([787c2b9](https://github.com/rom-weaver/rom-weaver/commit/787c2b918b07c6182e8ff7741153eb8af6191150))
* **webapp:** serve dotfiles from the Docker image ([#1676](https://github.com/rom-weaver/rom-weaver/issues/1676)) ([40a1cac](https://github.com/rom-weaver/rom-weaver/commit/40a1cac78358ef9f33a4fc67714fe321b8f4eb61))
* **webapp:** show emulator storage recovery and localize out-of-memory headlines ([#1753](https://github.com/rom-weaver/rom-weaver/issues/1753)) ([efedeb3](https://github.com/rom-weaver/rom-weaver/commit/efedeb3d9b5d4a8515782c6f8f34babf7a002548))
* **webapp:** skip phone close slide when the discard prompt opens ([#1794](https://github.com/rom-weaver/rom-weaver/issues/1794)) ([5933bf7](https://github.com/rom-weaver/rom-weaver/commit/5933bf70c24161f3cac372c94fa969212ce39edb))

### Security

* **webapp:** update vulnerable minimatch ([#1739](https://github.com/rom-weaver/rom-weaver/issues/1739)) ([e330660](https://github.com/rom-weaver/rom-weaver/commit/e330660d7a40071f5f335f11551e64345409fa98))

### Performance Improvements

* **patches:** stream patch output without spools ([#1743](https://github.com/rom-weaver/rom-weaver/issues/1743)) ([ea90421](https://github.com/rom-weaver/rom-weaver/commit/ea90421936f98bec60d99a59178eafda35099e1f))
* **webapp:** cache OPFS proxy directory handles ([#1793](https://github.com/rom-weaver/rom-weaver/issues/1793)) ([7cfb1d5](https://github.com/rom-weaver/rom-weaver/commit/7cfb1d51d5db87e7ce16de3c600f11139b7b28c9))
* **webapp:** cut file round trips in many-entry extract ([#1779](https://github.com/rom-weaver/rom-weaver/issues/1779)) ([aca70eb](https://github.com/rom-weaver/rom-weaver/commit/aca70ebee8c79523c5de117a5a944742274b3336))
* **webapp:** move staged extract files in OPFS ([#1786](https://github.com/rom-weaver/rom-weaver/issues/1786)) ([b2ec472](https://github.com/rom-weaver/rom-weaver/commit/b2ec472271cb1e2a693fe73a994e2c8dabfe3416))

### Documentation

* add console patch guides and ROM lookup steps ([#1756](https://github.com/rom-weaver/rom-weaver/issues/1756)) ([ce54f43](https://github.com/rom-weaver/rom-weaver/commit/ce54f43a1ac03dd3eb5469d5fbc7e5fa73673e91))
* add patch format browser guides ([#1742](https://github.com/rom-weaver/rom-weaver/issues/1742)) ([d8ac558](https://github.com/rom-weaver/rom-weaver/commit/d8ac55852de10e7b3c3bcc99bf5eff63cec0bac2))
* **ci:** correct Lighthouse, docs-audit, and smoke artifact text ([#1785](https://github.com/rom-weaver/rom-weaver/issues/1785)) ([dc2a3c1](https://github.com/rom-weaver/rom-weaver/commit/dc2a3c1912c8c21e52bc5980423595a3fa2aa5a3))
* **ci:** list the Docker entrypoint among webapp image inputs ([#1702](https://github.com/rom-weaver/rom-weaver/issues/1702)) ([b372883](https://github.com/rom-weaver/rom-weaver/commit/b3728830c5d63beb68b0599773d8fb1ea57479ce))
* **hosting:** keep isolation headers on the Nginx 404 ([#1707](https://github.com/rom-weaver/rom-weaver/issues/1707)) ([82334ff](https://github.com/rom-weaver/rom-weaver/commit/82334ff3b6bdd3f5f99be14330b272c5c7f8ce95))
* show test and download in the README video ([#1761](https://github.com/rom-weaver/rom-weaver/issues/1761)) ([143d334](https://github.com/rom-weaver/rom-weaver/commit/143d3346cc64238c6eeff07292c30d5d58690b65))

### Developer Experience

* make the pre-push hook faster ([#1754](https://github.com/rom-weaver/rom-weaver/issues/1754)) ([f6912a2](https://github.com/rom-weaver/rom-weaver/commit/f6912a25c70ccc2063660df9d2a0093baa113c5d))
* pre-push bundle checks and shared wasm builds ([#1678](https://github.com/rom-weaver/rom-weaver/issues/1678)) ([089489d](https://github.com/rom-weaver/rom-weaver/commit/089489da4f9e4d11566e475859e3364e978ac104))
* **wasm:** use the fast build for local work ([#1763](https://github.com/rom-weaver/rom-weaver/issues/1763)) ([bbd4997](https://github.com/rom-weaver/rom-weaver/commit/bbd4997ee96d761037f4107d338617de60e8f73d))

### Dependencies

* bump lzma-rust2 from 0.24.0 to 0.25.0 ([#1734](https://github.com/rom-weaver/rom-weaver/issues/1734)) ([4dbb344](https://github.com/rom-weaver/rom-weaver/commit/4dbb344ee2ae1bb43dc40bf5b96ad755dbf0f1b0))
* bump oxlint from 1.90.0 to 1.91.0 in the root-npm group ([#1729](https://github.com/rom-weaver/rom-weaver/issues/1729)) ([98069ad](https://github.com/rom-weaver/rom-weaver/commit/98069ad01cabe3fa5fcc4464ecdcff7bf32b23d5))
* bump taiki-e/install-action from 2.88.1 to 2.90.2 in the actions group ([#1731](https://github.com/rom-weaver/rom-weaver/issues/1731)) ([f90ef1c](https://github.com/rom-weaver/rom-weaver/commit/f90ef1c4868b79dfb60ac038de87f4eae6301f32))
* bump taiki-e/install-action from 2.90.2 to 2.90.3 in the actions group ([#1799](https://github.com/rom-weaver/rom-weaver/issues/1799)) ([af71294](https://github.com/rom-weaver/rom-weaver/commit/af71294a6f918b0e4a7c3bb2b7357f8db6d9c0ac))
* bump the build-toolchain group in /packages/rom-weaver-webapp with 2 updates ([#1796](https://github.com/rom-weaver/rom-weaver/issues/1796)) ([e2cb701](https://github.com/rom-weaver/rom-weaver/commit/e2cb7012ec331f0a909fe67efa1ac389df798f4e))
* bump the build-toolchain group in /packages/rom-weaver-webapp with 6 updates ([#1730](https://github.com/rom-weaver/rom-weaver/issues/1730)) ([4463f39](https://github.com/rom-weaver/rom-weaver/commit/4463f39a3141f06013dc80067f262c50a0b94062))
* bump the linting group across 1 directory with 4 updates ([#1732](https://github.com/rom-weaver/rom-weaver/issues/1732)) ([abcfb81](https://github.com/rom-weaver/rom-weaver/commit/abcfb812a754055b0c058d5e58f8abddfbf4630e))
* bump the linting group in /packages/rom-weaver-webapp with 4 updates ([#1797](https://github.com/rom-weaver/rom-weaver/issues/1797)) ([0221beb](https://github.com/rom-weaver/rom-weaver/commit/0221beb87b3a73c7c285cccae6a44f08385bcb49))
* bump the other-webapp group in /packages/rom-weaver-webapp with 12 updates ([#1735](https://github.com/rom-weaver/rom-weaver/issues/1735)) ([aa81287](https://github.com/rom-weaver/rom-weaver/commit/aa81287cbbe4fcc63a0054f762de34eb34d84046))
* bump the other-webapp group in /packages/rom-weaver-webapp with 8 updates ([#1800](https://github.com/rom-weaver/rom-weaver/issues/1800)) ([5a85f33](https://github.com/rom-weaver/rom-weaver/commit/5a85f331c41865a141bfc68f00385c38bd9640ad))
* bump the root-npm group with 3 updates ([#1795](https://github.com/rom-weaver/rom-weaver/issues/1795)) ([549a7aa](https://github.com/rom-weaver/rom-weaver/commit/549a7aa8924215bae2d781995dd19837fe6a0a8f))
* bump the rust-dependencies group with 7 updates ([#1733](https://github.com/rom-weaver/rom-weaver/issues/1733)) ([83ad165](https://github.com/rom-weaver/rom-weaver/commit/83ad16552f2b3a363765009d68f67a9b07ca7e61))
* bump the rust-dependencies group with 7 updates ([#1798](https://github.com/rom-weaver/rom-weaver/issues/1798)) ([76d7c99](https://github.com/rom-weaver/rom-weaver/commit/76d7c9909ec84c7445f6531ac230b64208a10c02))

<details>
<summary>Internal</summary>

* broaden package keywords and descriptions for search ([#1759](https://github.com/rom-weaver/rom-weaver/issues/1759)) ([a7ed170](https://github.com/rom-weaver/rom-weaver/commit/a7ed17054388dd1b37e8ea2db11488a30b50b492))
* build identify data once when parallel checks need it ([#1826](https://github.com/rom-weaver/rom-weaver/issues/1826)) ([630b5dc](https://github.com/rom-weaver/rom-weaver/commit/630b5dc12bbfcd0dbc278cf0e863708a63914097))
* build workspace crates incrementally in the pre-commit Cargo checks ([#1824](https://github.com/rom-weaver/rom-weaver/issues/1824)) ([aaa4945](https://github.com/rom-weaver/rom-weaver/commit/aaa49455f3db81bb1c0f3ff3be8f4f9c08a00772))
* cache the fuzz workspace in rust-lint and fuzz-check the nightly ([#1788](https://github.com/rom-weaver/rom-weaver/issues/1788)) ([c8c31eb](https://github.com/rom-weaver/rom-weaver/commit/c8c31eb801cd33093e6bc4596dccab93d300d48b))
* cache the webapp image wasm compile across docs and webapp edits ([#1784](https://github.com/rom-weaver/rom-weaver/issues/1784)) ([9e45f28](https://github.com/rom-weaver/rom-weaver/commit/9e45f2852502109fc3b778050d3d3dbb6d0ccb9f))
* classify engine errors by stable codes ([#1690](https://github.com/rom-weaver/rom-weaver/issues/1690)) ([2216235](https://github.com/rom-weaver/rom-weaver/commit/2216235c2eb06cc1470d1601bae545b994a5fa12))
* deploy the tested webapp bundle to each channel when CI built one ([#1768](https://github.com/rom-weaver/rom-weaver/issues/1768)) ([34a04ab](https://github.com/rom-weaver/rom-weaver/commit/34a04ab74f5550eb0986e85627115a1ca47839a1))
* **deps:** silence ts-rs serde attribute warnings ([#1751](https://github.com/rom-weaver/rom-weaver/issues/1751)) ([b3590c4](https://github.com/rom-weaver/rom-weaver/commit/b3590c4836dcebe1e520c80ff77294ad652f9627))
* **docker:** smoke with runner Chrome on amd64 and build CLI man pages in one cargo call ([#1804](https://github.com/rom-weaver/rom-weaver/issues/1804)) ([5a036b5](https://github.com/rom-weaver/rom-weaver/commit/5a036b546ac3c414b578f070bef5306be282c6ce))
* generate webapp hook inputs in worktree setup ([#1682](https://github.com/rom-weaver/rom-weaver/issues/1682)) ([528bf92](https://github.com/rom-weaver/rom-weaver/commit/528bf92e2e907f2b9a072899be6db0b2ca02fc02))
* install ccache through mise instead of apt ([#1817](https://github.com/rom-weaver/rom-weaver/issues/1817)) ([608e8bc](https://github.com/rom-weaver/rom-weaver/commit/608e8bcd3388af30d4f1f98f725aac19b17e1347))
* key the Cargo cache on profile settings ([#1774](https://github.com/rom-weaver/rom-weaver/issues/1774)) ([c410f2c](https://github.com/rom-weaver/rom-weaver/commit/c410f2ce0d2c220175e7bb4ed4bc4515cf2f8b01))
* **patches:** kill bps mutation survivors ([#1778](https://github.com/rom-weaver/rom-weaver/issues/1778)) ([5dedb29](https://github.com/rom-weaver/rom-weaver/commit/5dedb29417cc10a43014c8e195b77bdd26e4d959))
* pin release toolchain to the mise version ([#1740](https://github.com/rom-weaver/rom-weaver/issues/1740)) ([539aa30](https://github.com/rom-weaver/rom-weaver/commit/539aa300701429196ed5e69e67fb9d4eaa217282))
* prime the pre-commit clippy target in new worktrees ([#1827](https://github.com/rom-weaver/rom-weaver/issues/1827)) ([c1ad8bb](https://github.com/rom-weaver/rom-weaver/commit/c1ad8bb38f516c43422dd03d7c817a82235e3185))
* **release:** reuse the release pull request's WASM module on tag runs ([#1674](https://github.com/rom-weaver/rom-weaver/issues/1674)) ([0214c84](https://github.com/rom-weaver/rom-weaver/commit/0214c8495de2dc627c4478a9c9c646bf5e54d05e))
* repair Docker, Windows and mutation checks ([#1737](https://github.com/rom-weaver/rom-weaver/issues/1737)) ([4913548](https://github.com/rom-weaver/rom-weaver/commit/4913548921786a1019c5a7dee1a62266d0226963))
* replace deprecated mise backend, raise sccache cap ([#1749](https://github.com/rom-weaver/rom-weaver/issues/1749)) ([6ddf51e](https://github.com/rom-weaver/rom-weaver/commit/6ddf51e443527f916fed4e191a88d45a6d4a90f6))
* restamp tested bundles for tags and unchanged webapps ([#1770](https://github.com/rom-weaver/rom-weaver/issues/1770)) ([d8d9b2c](https://github.com/rom-weaver/rom-weaver/commit/d8d9b2cd64895e5c199fd8a3d6c6d8ff108498b5))
* retry transient Cloudflare deploy failures ([#1738](https://github.com/rom-weaver/rom-weaver/issues/1738)) ([1969b16](https://github.com/rom-weaver/rom-weaver/commit/1969b16c0cad93ab60d41230b5b56cc4b1c96224))
* reuse brotli and icon work, batch doc-date git reads ([#1767](https://github.com/rom-weaver/rom-weaver/issues/1767)) ([0baa277](https://github.com/rom-weaver/rom-weaver/commit/0baa2770c76ad0957a02a905c553b63f579e64e3))
* reuse the ARM webapp module unless the docker job's inputs changed ([#1822](https://github.com/rom-weaver/rom-weaver/issues/1822)) ([b8a2cbe](https://github.com/rom-weaver/rom-weaver/commit/b8a2cbe2ae6591e25f3cfe26f7796e82ca77ee41))
* reuse the arm64 wasm module on main pushes ([#1775](https://github.com/rom-weaver/rom-weaver/issues/1775)) ([d83bab5](https://github.com/rom-weaver/rom-weaver/commit/d83bab586eed97dcf9ba48dcd1d21d1a4ce0d5f7))
* **rust:** compile the workspace once in the Rust test job ([#1806](https://github.com/rom-weaver/rom-weaver/issues/1806)) ([a187760](https://github.com/rom-weaver/rom-weaver/commit/a18776089cf30ec0027068a2532dff6ba3696f0b))
* **rust:** reuse unchanged workspace crates in the Rust test job ([#1809](https://github.com/rom-weaver/rom-weaver/issues/1809)) ([5ff1df5](https://github.com/rom-weaver/rom-weaver/commit/5ff1df509f1e1be522df86b535bb236cfcbf27f6))
* **setup:** bound the libclang search to the apt layout depth ([#1807](https://github.com/rom-weaver/rom-weaver/issues/1807)) ([881faee](https://github.com/rom-weaver/rom-weaver/commit/881faee926401b2c77a36ebaea0a333c1b9f1f84))
* shard the browser test job across two runners ([#1781](https://github.com/rom-weaver/rom-weaver/issues/1781)) ([0fa4186](https://github.com/rom-weaver/rom-weaver/commit/0fa4186569871a1ee07bb789695916d28f8270d9))
* share cached work in identify builds, browser tests, and fuzz jobs ([#1771](https://github.com/rom-weaver/rom-weaver/issues/1771)) ([6b5f425](https://github.com/rom-weaver/rom-weaver/commit/6b5f425131bb616aec8799fd1e6e3d5f4924558c))
* share identify cache hash and release PR flag ([#1741](https://github.com/rom-weaver/rom-weaver/issues/1741)) ([d5c789f](https://github.com/rom-weaver/rom-weaver/commit/d5c789fa57ca63b9e0e67c5a5ad0bf39e28faa29))
* share the typegen build with the man page check ([#1783](https://github.com/rom-weaver/rom-weaver/issues/1783)) ([bf9a788](https://github.com/rom-weaver/rom-weaver/commit/bf9a788f4efd3a2be06ee49e09a25791790c4e54))
* skip WebKit E2E for pull requests that change only Vitest inputs ([#1821](https://github.com/rom-weaver/rom-weaver/issues/1821)) ([46afe30](https://github.com/rom-weaver/rom-weaver/commit/46afe305e5c145d789fc74da712138c13a2d55c2))
* speed up Rust tests with optimized dev dependencies ([#1772](https://github.com/rom-weaver/rom-weaver/issues/1772)) ([6b89874](https://github.com/rom-weaver/rom-weaver/commit/6b89874851f8ba2a898b9b1da8bc3c7bb220c447))
* stop the nightly mutation lane from stalling and going unnoticed ([#1823](https://github.com/rom-weaver/rom-weaver/issues/1823)) ([39a9076](https://github.com/rom-weaver/rom-weaver/commit/39a9076ecab0557db5cbb4b6a72484109dba9329))
* take the pull request diff base from the tested merge commit ([#1820](https://github.com/rom-weaver/rom-weaver/issues/1820)) ([f2f7f7d](https://github.com/rom-weaver/rom-weaver/commit/f2f7f7db9122836898069c8853d3485777a84687))
* **wasm:** install a pinned sccache so remapped rustc calls cache ([#1810](https://github.com/rom-weaver/rom-weaver/issues/1810)) ([89983fb](https://github.com/rom-weaver/rom-weaver/commit/89983fbd000a7d37862acddb28c8c4fe493bd774))
* **wasm:** install sccache through mise ([#1814](https://github.com/rom-weaver/rom-weaver/issues/1814)) ([b2ea1a8](https://github.com/rom-weaver/rom-weaver/commit/b2ea1a85bca24ea69b7d8b51a90f11ac2fde0519))
* **wasm:** reuse the pre-push WASM build more often ([#1750](https://github.com/rom-weaver/rom-weaver/issues/1750)) ([93001ec](https://github.com/rom-weaver/rom-weaver/commit/93001ec19fd88ff0433b1113d82fce0adab2405e))
* **webapp:** balance browser test shards by recorded duration ([#1787](https://github.com/rom-weaver/rom-weaver/issues/1787)) ([554dae8](https://github.com/rom-weaver/rom-weaver/commit/554dae85aa6f2088c0696bfecae9b9bced7f0526))
* **webapp:** compress static asset sidecars in parallel ([#1808](https://github.com/rom-weaver/rom-weaver/issues/1808)) ([61bc37c](https://github.com/rom-weaver/rom-weaver/commit/61bc37cb344d52b474190ef72cfc62b3a79abdc7))
* **webapp:** fit docs headers in 100-rule cap ([#1755](https://github.com/rom-weaver/rom-weaver/issues/1755)) ([a835579](https://github.com/rom-weaver/rom-weaver/commit/a8355796134a44d4ea87dd84578cd1ba10182874))
* **webapp:** fix two flaky browser tests ([#1819](https://github.com/rom-weaver/rom-weaver/issues/1819)) ([a55f4d2](https://github.com/rom-weaver/rom-weaver/commit/a55f4d220320aa81ca8926f440af660110c6a061))
* **webapp:** keep the legacy route map out of the data-reading module ([#1718](https://github.com/rom-weaver/rom-weaver/issues/1718)) ([022fc07](https://github.com/rom-weaver/rom-weaver/commit/022fc077d7c2560312929f946cc0bd9c042d85ae))
* **webapp:** retry only failed browser tests first ([#1813](https://github.com/rom-weaver/rom-weaver/issues/1813)) ([3e8875c](https://github.com/rom-weaver/rom-weaver/commit/3e8875c15461cd8f492cfeb516a48c7611a89f7e))
* **webapp:** reuse the wasm job's rendered icons in the static job ([#1791](https://github.com/rom-weaver/rom-weaver/issues/1791)) ([d42acd4](https://github.com/rom-weaver/rom-weaver/commit/d42acd41bcce4e14134ccb0f0812ecc47ff33ea5))
* **webapp:** run e2e audits and docs in parallel ([#1777](https://github.com/rom-weaver/rom-weaver/issues/1777)) ([612bf45](https://github.com/rom-weaver/rom-weaver/commit/612bf45e4ef67a217d718c711569be2135dc3e46))
* **webapp:** run Lighthouse in its own job beside the static checks ([#1780](https://github.com/rom-weaver/rom-weaver/issues/1780)) ([3600dc3](https://github.com/rom-weaver/rom-weaver/commit/3600dc3cbe5c7ff438c84e53dbc6f398a45ff09a))
* **webapp:** run WebKit docs audit after the stateful accessibility audit ([#1782](https://github.com/rom-weaver/rom-weaver/issues/1782)) ([b6e8fa9](https://github.com/rom-weaver/rom-weaver/commit/b6e8fa9cd0a3035ad9b86f8121251fcec0948787))
* **webapp:** run WebKit E2E as two parallel legs ([#1790](https://github.com/rom-weaver/rom-weaver/issues/1790)) ([bd9bc35](https://github.com/rom-weaver/rom-weaver/commit/bd9bc35e90db488e8c6c1682325d1ddaf1d704b7))
* **webapp:** scan one docs fixture page with axe instead of every guide ([#1803](https://github.com/rom-weaver/rom-weaver/issues/1803)) ([2f7a378](https://github.com/rom-weaver/rom-weaver/commit/2f7a3786fa748e064140584a33b282252efbc57f))
* **webapp:** skip the per-test runner warm-up in the patcher browser hooks ([#1811](https://github.com/rom-weaver/rom-weaver/issues/1811)) ([1b7a7fb](https://github.com/rom-weaver/rom-weaver/commit/1b7a7fbfa1f579d62c051a382ba6714a25f5cc84))
* **webapp:** skip the repeated runner reset between patcher browser tests ([#1805](https://github.com/rom-weaver/rom-weaver/issues/1805)) ([cd65bd5](https://github.com/rom-weaver/rom-weaver/commit/cd65bd55aff1aae488057529ffaac5cd33cc5b3d))
* **webapp:** speed up the browser test suite ([#1773](https://github.com/rom-weaver/rom-weaver/issues/1773)) ([b6b84f1](https://github.com/rom-weaver/rom-weaver/commit/b6b84f158120baf2ec0b053138133c688c569490))
* **webapp:** speed up the link audit ([#1776](https://github.com/rom-weaver/rom-weaver/issues/1776)) ([93420f1](https://github.com/rom-weaver/rom-weaver/commit/93420f150b746dfb96096e1a7888f0afd9aa4892))
* **webapp:** split the browser suite across three runners ([#1818](https://github.com/rom-weaver/rom-weaver/issues/1818)) ([bf701ed](https://github.com/rom-weaver/rom-weaver/commit/bf701edad5e336d94bb8f016cdd7941cee8675f3))
* **webapp:** split the weave-session browser test into three files ([#1825](https://github.com/rom-weaver/rom-weaver/issues/1825)) ([530e1e6](https://github.com/rom-weaver/rom-weaver/commit/530e1e60b6c0272970a6afe79470eebfdeb12222))
* **webapp:** wait for guide scroll before clicks ([#1815](https://github.com/rom-weaver/rom-weaver/issues/1815)) ([3a52c5d](https://github.com/rom-weaver/rom-weaver/commit/3a52c5dfa908a3bfcf5046352e9af022d1f10f49))
* **webapp:** wait for startup workers to settle ([#1816](https://github.com/rom-weaver/rom-weaver/issues/1816)) ([04aab46](https://github.com/rom-weaver/rom-weaver/commit/04aab462b3f944862837dc210f3daebc8ea65411))
</details>
</details>

## [0.24.0](https://github.com/rom-weaver/rom-weaver/releases/tag/v0.24.0) (2026-11-05)

### Highlights

#### New features

* Trim is out of beta: it no longer needs beta tools, and it no longer offers CHD for Xbox XISO images ([#1633](https://github.com/rom-weaver/rom-weaver/issues/1633))
* Keep the ROMs you test between visits (off by default) and download all your saves as a ZIP backup, from the Test and Storage pages ([#1638](https://github.com/rom-weaver/rom-weaver/issues/1638))
* Apply Dreamcast DCP patches to GD-ROM discs in the browser, on the Apply page ([#1641](https://github.com/rom-weaver/rom-weaver/issues/1641))
* Restore the padding of trimmed NDS, GBA, and 3DS ROMs from the Trim page ([#1630](https://github.com/rom-weaver/rom-weaver/issues/1630))
* Famicom Disk System games now start on the Test page, using a bundled free BIOS ([#1643](https://github.com/rom-weaver/rom-weaver/issues/1643))
* Saturn games on the Test page now start with a bundled free BIOS ([#1658](https://github.com/rom-weaver/rom-weaver/issues/1658))
* PSP EBOOT.PBP packages with PSAR data are now kept intact instead of being rejected as PS1 discs ([#1531](https://github.com/rom-weaver/rom-weaver/issues/1531))

#### Improvements

* Home and docs pages load less code, repeat visits open from the offline copy first, and identify data downloads before emulator cores (#1556, #1557, #1558)
* Trim checks archive members before extracting them, so a GameCube or Wii disc inside an archive, even a nested one, is declined without being written to temp space or browser storage (#1640, #1651)
* Number fields in Save Editor (still in beta) now have plus and minus buttons and a slider between the lowest and highest value ([#1621](https://github.com/rom-weaver/rom-weaver/issues/1621))
* To create xdelta patches, choose the xdelta format instead of vcdiff ([#1600](https://github.com/rom-weaver/rom-weaver/issues/1600))
* Use Compress for GameCube and Wii discs ([#1631](https://github.com/rom-weaver/rom-weaver/issues/1631))

#### Fixes

* WIA and RVZ extraction now verifies the image's integrity hashes, so a corrupted image no longer extracts silently to a different ISO ([#1612](https://github.com/rom-weaver/rom-weaver/issues/1612))
* Dropping a GD-ROM CHD into the browser no longer hangs on machines with many cores ([#1642](https://github.com/rom-weaver/rom-weaver/issues/1642))
* Unmarked GD-ROM CUEs now become GD-ROM CHDs and are accepted for DCP patches, instead of being treated as CD discs ([#1654](https://github.com/rom-weaver/rom-weaver/issues/1654))
* Trimming a GameCube or Wii disc to CHD, ZIP, 7z, or Z3DS now fails with a clear error instead of writing RVZ data under that name ([#1613](https://github.com/rom-weaver/rom-weaver/issues/1613))
* Archives that contain other archives now keep every ROM and patch ([#1622](https://github.com/rom-weaver/rom-weaver/issues/1622))
* Browser ZIP and 7z creation now refuses an incomplete split WBFS set instead of producing an archive that cannot extract ([#1597](https://github.com/rom-weaver/rom-weaver/issues/1597))
* Create no longer offers BPS for ROM pairs too large for BPS to create ([#1615](https://github.com/rom-weaver/rom-weaver/issues/1615))
* 7z archives that use Deflate64 now extract ([#1611](https://github.com/rom-weaver/rom-weaver/issues/1611))

### ⚠ BREAKING CHANGES

* stop trimming GameCube and Wii discs ([#1631](https://github.com/rom-weaver/rom-weaver/issues/1631))
* **cli:** make --format vcdiff write plain VCDIFF ([#1600](https://github.com/rom-weaver/rom-weaver/issues/1600))

<details>
<summary>All changes</summary>

[Compare v0.23.0...v0.24.0](https://github.com/rom-weaver/rom-weaver/compare/v0.23.0...v0.24.0)

### Features

* move Trim out of beta and block XISO to CHD ([#1633](https://github.com/rom-weaver/rom-weaver/issues/1633)) ([5575310](https://github.com/rom-weaver/rom-weaver/commit/5575310eefae03f8bb63a064b564d983aa0e6555))
* **patches:** tag xdelta patches with the rom-weaver version ([#1598](https://github.com/rom-weaver/rom-weaver/issues/1598)) ([51ee311](https://github.com/rom-weaver/rom-weaver/commit/51ee3113fb263fc3aab198b864993bac59c83ad4))
* **pbp:** preserve PSP packages with PSAR ([#1531](https://github.com/rom-weaver/rom-weaver/issues/1531)) ([c268d94](https://github.com/rom-weaver/rom-weaver/commit/c268d94be250888415de4c3437e653fc29e0a952))
* restore trimmed ROM padding in the browser ([#1630](https://github.com/rom-weaver/rom-weaver/issues/1630)) ([f7f3289](https://github.com/rom-weaver/rom-weaver/commit/f7f328998cfecb1c2603098b60a2673048443514))
* **webapp:** apply Dreamcast DCP patches in the browser ([#1641](https://github.com/rom-weaver/rom-weaver/issues/1641)) ([5507543](https://github.com/rom-weaver/rom-weaver/commit/5507543e32ad999b8d4293e313d0cd36eb2ad92a))
* **webapp:** bundle a free FDS BIOS so Famicom Disk System games start ([#1643](https://github.com/rom-weaver/rom-weaver/issues/1643)) ([7f921ee](https://github.com/rom-weaver/rom-weaver/commit/7f921ee13a5db50784042dc057467a04564efb9c))
* **webapp:** bundle a free Saturn BIOS for the Saturn core ([#1658](https://github.com/rom-weaver/rom-weaver/issues/1658)) ([efadd9e](https://github.com/rom-weaver/rom-weaver/commit/efadd9ea079d26f3aaf0e18ab4246ee8c7a7f93e))
* **webapp:** keep tested ROMs and back up saves ([#1638](https://github.com/rom-weaver/rom-weaver/issues/1638)) ([3b3238a](https://github.com/rom-weaver/rom-weaver/commit/3b3238ab88b3af9e3cc7062e5df1c98c134f6627))

### User Experience

* **release:** lead highlights with best feature ([#1486](https://github.com/rom-weaver/rom-weaver/issues/1486)) ([a9dec62](https://github.com/rom-weaver/rom-weaver/commit/a9dec62806c4be47c32bcacb8206684207b03aaa))
* stop trimming GameCube and Wii discs ([#1631](https://github.com/rom-weaver/rom-weaver/issues/1631)) ([b6178e3](https://github.com/rom-weaver/rom-weaver/commit/b6178e35ceabed7d64acd11e94f2df277c1d60f2))
* **webapp:** redesign save editor number fields, edit markers and toggles ([#1621](https://github.com/rom-weaver/rom-weaver/issues/1621)) ([541f573](https://github.com/rom-weaver/rom-weaver/commit/541f573cdead5ade28555ff94d22cdec4d686260))
* **webapp:** use descriptive workflow URLs ([#1579](https://github.com/rom-weaver/rom-weaver/issues/1579)) ([ac40908](https://github.com/rom-weaver/rom-weaver/commit/ac409080026d118eee1ed49d861d14090cba0799))

### Bug Fixes

* **chd:** reject FLAC compression level 9 ([#1538](https://github.com/rom-weaver/rom-weaver/issues/1538)) ([2398ea3](https://github.com/rom-weaver/rom-weaver/commit/2398ea32f3d52c9551c8ab76c2da5bbcd0aefba4))
* **cli:** check the swapped output before writing ([#1577](https://github.com/rom-weaver/rom-weaver/issues/1577)) ([89fc5ad](https://github.com/rom-weaver/rom-weaver/commit/89fc5ad7668cec2a1007f2d5cd620cdd39c050a7))
* **cli:** classify extension-less ingest payloads ([#1610](https://github.com/rom-weaver/rom-weaver/issues/1610)) ([a40729e](https://github.com/rom-weaver/rom-weaver/commit/a40729e7ff36f10cb6132015f70ab58c48a33bbc))
* **cli:** clean patch-apply staging on repeated signals ([#1543](https://github.com/rom-weaver/rom-weaver/issues/1543)) ([01cf7dd](https://github.com/rom-weaver/rom-weaver/commit/01cf7dd9da0f724238fb7aee9beec5e9813c1557))
* **cli:** extract only selected ingest ROMs, ignore README ([#1620](https://github.com/rom-weaver/rom-weaver/issues/1620)) ([5402b06](https://github.com/rom-weaver/rom-weaver/commit/5402b06b77acc1506d1b7c1508478c47e0d7458a))
* **cli:** keep every ROM and patch of an archive with nested archives ([#1622](https://github.com/rom-weaver/rom-weaver/issues/1622)) ([614b195](https://github.com/rom-weaver/rom-weaver/commit/614b195e92d711a1f9c701e0b0fc8c0b98827107))
* **cli:** keep existing outputs when forced apply fails ([#1539](https://github.com/rom-weaver/rom-weaver/issues/1539)) ([fb813d6](https://github.com/rom-weaver/rom-weaver/commit/fb813d69b76b0044527ae897c3d7be39e6e7f99f))
* **cli:** keep TUI recipes reproducible and honor force ([#1544](https://github.com/rom-weaver/rom-weaver/issues/1544)) ([c20a688](https://github.com/rom-weaver/rom-weaver/commit/c20a68852198b1743c9253d6f878df3a4ace921c))
* **cli:** make --format vcdiff write plain VCDIFF ([#1600](https://github.com/rom-weaver/rom-weaver/issues/1600)) ([a936a65](https://github.com/rom-weaver/rom-weaver/commit/a936a650926c455f7c67bdc18519c05004a4c452))
* **cli:** protect weave sources and handle Unicode names ([#1545](https://github.com/rom-weaver/rom-weaver/issues/1545)) ([431351d](https://github.com/rom-weaver/rom-weaver/commit/431351d9349321be77317e4c63e4039da2031ad3))
* **cli:** reject invalid disc outputs and hash every extracted disc container ([#1613](https://github.com/rom-weaver/rom-weaver/issues/1613)) ([3c24dfa](https://github.com/rom-weaver/rom-weaver/commit/3c24dfab5a3a7376daba4ddb1c8cffefdfbf7ec9))
* **cli:** stop offering BPS above the size it can create ([#1615](https://github.com/rom-weaver/rom-weaver/issues/1615)) ([8b1e563](https://github.com/rom-weaver/rom-weaver/commit/8b1e563b1d8db02cd4b5a0b3ba6e2855bc94bd89))
* **containers:** add 7z Deflate64, reject volumes ([#1611](https://github.com/rom-weaver/rom-weaver/issues/1611)) ([6f2a11f](https://github.com/rom-weaver/rom-weaver/commit/6f2a11fd8cbc4763bcfd8751f33d4c86c06315d7))
* **containers:** apply chd-rs upstream review fixes ([#1664](https://github.com/rom-weaver/rom-weaver/issues/1664)) ([19ddf25](https://github.com/rom-weaver/rom-weaver/commit/19ddf25653f84fa42fe7555a1bd2ff6387211731))
* **containers:** handle empty streams, archive links, and incomplete RAR5 ([#1542](https://github.com/rom-weaver/rom-weaver/issues/1542)) ([363111c](https://github.com/rom-weaver/rom-weaver/commit/363111c9622b7036c60403bdfbb171cc8a9512a7))
* **containers:** ingest bare compressed ROMs and patches ([#1590](https://github.com/rom-weaver/rom-weaver/issues/1590)) ([e501045](https://github.com/rom-weaver/rom-weaver/commit/e5010451ec97659862a0c5b0b949cb9bca15d991))
* **containers:** keep RAR5 Unicode names on musl ([#1575](https://github.com/rom-weaver/rom-weaver/issues/1575)) ([abc0404](https://github.com/rom-weaver/rom-weaver/commit/abc040419ea84b6aa4174c327332be024329e59f))
* **containers:** read GCZ images with sub-sector blocks ([#1591](https://github.com/rom-weaver/rom-weaver/issues/1591)) ([0130f9f](https://github.com/rom-weaver/rom-weaver/commit/0130f9f01cad1643c62be4eb6f010fa08aee9fe0))
* **containers:** refuse incomplete split WBFS archives and cover WBFS in the browser ([#1597](https://github.com/rom-weaver/rom-weaver/issues/1597)) ([3fc3c0f](https://github.com/rom-weaver/rom-weaver/commit/3fc3c0ff4d851fac6af30b30bdaa4d8126b26c00))
* **containers:** reject short non-final PBP blocks ([#1576](https://github.com/rom-weaver/rom-weaver/issues/1576)) ([c9cc8db](https://github.com/rom-weaver/rom-weaver/commit/c9cc8db0e2ac4374c9b423c067f1854ada4c61ed))
* **containers:** restore wia and rvz extraction speed ([#1656](https://github.com/rom-weaver/rom-weaver/issues/1656)) ([22e19ee](https://github.com/rom-weaver/rom-weaver/commit/22e19eea702a87d05b12770b37d52bc7341e0ed4))
* **containers:** verify WIA and RVZ integrity hashes ([#1612](https://github.com/rom-weaver/rom-weaver/issues/1612)) ([0037489](https://github.com/rom-weaver/rom-weaver/commit/003748952b4f561b9caf27131ba870951bd1097a))
* correct ROM checksum and header repair ([#1540](https://github.com/rom-weaver/rom-weaver/issues/1540)) ([857c529](https://github.com/rom-weaver/rom-weaver/commit/857c5294e11b5ae22d48bbf11ea3e770daaa1efe))
* detect unmarked gd-rom cues by content ([#1654](https://github.com/rom-weaver/rom-weaver/issues/1654)) ([ee052ad](https://github.com/rom-weaver/rom-weaver/commit/ee052adfbd8defd73c49d275efe0f9c43bdef257))
* **patches:** emit an empty window for empty-target VCDIFF patches ([#1592](https://github.com/rom-weaver/rom-weaver/issues/1592)) ([ced44b1](https://github.com/rom-weaver/rom-weaver/commit/ced44b166402aa16bf8f24c3075bdf1175d325d2))
* **patches:** reject corrupt PAT and implausible output sizes ([#1589](https://github.com/rom-weaver/rom-weaver/issues/1589)) ([cc2cdc9](https://github.com/rom-weaver/rom-weaver/commit/cc2cdc9fa22431c805053a4692f65a7c8e3f3b61))
* **patches:** repair APSGBA and IPS32 creation and explain raw container patches ([#1541](https://github.com/rom-weaver/rom-weaver/issues/1541)) ([c03d761](https://github.com/rom-weaver/rom-weaver/commit/c03d76166cd4f43e62edd9f73afbf1d8749ffa8b))
* **pbp:** preserve complete PBP Test sessions ([#1532](https://github.com/rom-weaver/rom-weaver/issues/1532)) ([7eb5bc2](https://github.com/rom-weaver/rom-weaver/commit/7eb5bc2ec6a8959e21348c1bff2a3c8bb7899d45))
* **pbp:** preserve cue track timestamps ([#1529](https://github.com/rom-weaver/rom-weaver/issues/1529)) ([f5c54c1](https://github.com/rom-weaver/rom-weaver/commit/f5c54c17498f3f7d5e5f79f6eb8e385437c93f56))
* **pbp:** preserve the full disc extent ([#1511](https://github.com/rom-weaver/rom-weaver/issues/1511)) ([74288c2](https://github.com/rom-weaver/rom-weaver/commit/74288c2ff234dbde4fc58e61ff8692a4b8ab000f))
* stop GD-ROM CHD extraction hanging the browser ([#1642](https://github.com/rom-weaver/rom-weaver/issues/1642)) ([c09eddc](https://github.com/rom-weaver/rom-weaver/commit/c09eddc7c84b8496c2e23a6bdff687bddb594d4a))
* **webapp:** add displayName to ai-catalog entry ([#1554](https://github.com/rom-weaver/rom-weaver/issues/1554)) ([3d21846](https://github.com/rom-weaver/rom-weaver/commit/3d2184613bc07e74c219a6deebb63b35f21f4163))
* **webapp:** blame the patch file for BPS/UPS patch CRC failures ([#1498](https://github.com/rom-weaver/rom-weaver/issues/1498)) ([887ac25](https://github.com/rom-weaver/rom-weaver/commit/887ac2586706cec647479b61cbf31d149646be30))
* **webapp:** correct es/de wording for damaged-patch and step strings ([#1534](https://github.com/rom-weaver/rom-weaver/issues/1534)) ([2844b7c](https://github.com/rom-weaver/rom-weaver/commit/2844b7c8fbf366ce389b1671c6573132144cbb5c))
* **webapp:** create from container payloads and raw XISO ([#1502](https://github.com/rom-weaver/rom-weaver/issues/1502)) ([1660f83](https://github.com/rom-weaver/rom-weaver/commit/1660f835e4eaac908daa4939a6ef2c87ec15f305))
* **webapp:** default Saturn to the 4 MB RAM cartridge ([#1639](https://github.com/rom-weaver/rom-weaver/issues/1639)) ([a25a185](https://github.com/rom-weaver/rom-weaver/commit/a25a185b662dda15f03f6e104672469f078425b6))
* **webapp:** do not let pending identification downloads block Apply ([#1508](https://github.com/rom-weaver/rom-weaver/issues/1508)) ([87c1b2e](https://github.com/rom-weaver/rom-weaver/commit/87c1b2e93ed812b632772c6abbf682db6c4d5767))
* **webapp:** enforce the weave final-output checksum on apply ([#1510](https://github.com/rom-weaver/rom-weaver/issues/1510)) ([7943bba](https://github.com/rom-weaver/rom-weaver/commit/7943bbafbd8c1448e98893152c65c9bc576c9f7c))
* **webapp:** explain bare-patch default and archive errors ([#1496](https://github.com/rom-weaver/rom-weaver/issues/1496)) ([d81948b](https://github.com/rom-weaver/rom-weaver/commit/d81948b4e416aeea1c932568778f2b35e42c3541))
* **webapp:** fail the build on links that break without &lt;base&gt; ([#1561](https://github.com/rom-weaver/rom-weaver/issues/1561)) ([147fb05](https://github.com/rom-weaver/rom-weaver/commit/147fb050160eb9ed22c48d7afff8f4343c0a0508))
* **webapp:** isolate WebKit audit storage ([#1652](https://github.com/rom-weaver/rom-weaver/issues/1652)) ([cdf2df9](https://github.com/rom-weaver/rom-weaver/commit/cdf2df9c20dbac8df0515f39ab6321d25dfa8152))
* **webapp:** keep every prerendered workflow panel settled on first load ([#1560](https://github.com/rom-weaver/rom-weaver/issues/1560)) ([6ab6fe5](https://github.com/rom-weaver/rom-weaver/commit/6ab6fe54d37868a807f07d11c03189767c89ef03))
* **webapp:** keep NFS keys grouped and refresh formats on swap ([#1497](https://github.com/rom-weaver/rom-weaver/issues/1497)) ([9588d72](https://github.com/rom-weaver/rom-weaver/commit/9588d727def269a3a30a2765b9763b62a192a3fd))
* **webapp:** keep the OPFS lease and gates after a failed sweep ([#1570](https://github.com/rom-weaver/rom-weaver/issues/1570)) ([11e26d9](https://github.com/rom-weaver/rom-weaver/commit/11e26d98b6127a84b0d526ccfa758205f32ae159))
* **webapp:** keep the weave final check off user cheats and clear stale apply errors ([#1533](https://github.com/rom-weaver/rom-weaver/issues/1533)) ([924eefb](https://github.com/rom-weaver/rom-weaver/commit/924eefb8a9d627410101ccdf8642ae88fb54161a))
* **webapp:** link workflow tabs from guides by root path ([#1553](https://github.com/rom-weaver/rom-weaver/issues/1553)) ([2196f1d](https://github.com/rom-weaver/rom-weaver/commit/2196f1da995ab0092c6a91c582b5892f62fb7be2))
* **webapp:** order OPFS cleanup around output work ([#1578](https://github.com/rom-weaver/rom-weaver/issues/1578)) ([bfd50cc](https://github.com/rom-weaver/rom-weaver/commit/bfd50cc9004ce156f12399a3d547fc11e74b86e7))
* **webapp:** re-identify timed-out trim and create inputs once the lookup settles ([#1535](https://github.com/rom-weaver/rom-weaver/issues/1535)) ([953670e](https://github.com/rom-weaver/rom-weaver/commit/953670e29a4dc4b81cec5721da59b0abdfbf7359))
* **webapp:** reset only the current tab scratch ([#1609](https://github.com/rom-weaver/rom-weaver/issues/1609)) ([0875ef9](https://github.com/rom-weaver/rom-weaver/commit/0875ef96468f63296a5274e9be486f0e7affcd48))
* **webapp:** resolve HTML screenshot paths in doc Markdown exports ([#1595](https://github.com/rom-weaver/rom-weaver/issues/1595)) ([d2a691a](https://github.com/rom-weaver/rom-weaver/commit/d2a691a4821578380a945e37d3dd1226d08ded22))
* **webapp:** restore Apply's mobile scroll reserve once a card is staged ([#1571](https://github.com/rom-weaver/rom-weaver/issues/1571)) ([8f0fc59](https://github.com/rom-weaver/rom-weaver/commit/8f0fc59b325b98cb22aeb855eaa247d29032e110))
* **webapp:** route extension-less and split-WBFS drops correctly ([#1593](https://github.com/rom-weaver/rom-weaver/issues/1593)) ([b7e887f](https://github.com/rom-weaver/rom-weaver/commit/b7e887f102a90160159f262b6ccf98b00944c898))
* **webapp:** share one runtime import in the compress form ([#1493](https://github.com/rom-weaver/rom-weaver/issues/1493)) ([d6c1ffe](https://github.com/rom-weaver/rom-weaver/commit/d6c1ffe3a0d492b68f704eeb9c11f2dc52e3c1e7))
* **webapp:** stop clipping settings values ([#1634](https://github.com/rom-weaver/rom-weaver/issues/1634)) ([c559c9c](https://github.com/rom-weaver/rom-weaver/commit/c559c9c8304ba10546ecbab6b52c715a2d8253fc))
* **webapp:** stop duplicate drop cards and invalid disc output choices ([#1614](https://github.com/rom-weaver/rom-weaver/issues/1614)) ([f7e7d45](https://github.com/rom-weaver/rom-weaver/commit/f7e7d45c66023dad1fd5b4d258ae8b5a43677bc7))
* **webapp:** wait for the boot OPFS sweep before commands ([#1559](https://github.com/rom-weaver/rom-weaver/issues/1559)) ([64f45d1](https://github.com/rom-weaver/rom-weaver/commit/64f45d1cb791a561dd35d1a680eb6fc58a8ffd2f))

### Localization

* **webapp:** use the hex step badge number in every language ([#1509](https://github.com/rom-weaver/rom-weaver/issues/1509)) ([5b58094](https://github.com/rom-weaver/rom-weaver/commit/5b58094f39edd3b2645798c78c35013b9ea94e5c))

### Performance Improvements

* **containers:** fit single-output chd extracts in the wasm thread pool ([#1660](https://github.com/rom-weaver/rom-weaver/issues/1660)) ([64406a2](https://github.com/rom-weaver/rom-weaver/commit/64406a23e8bf474883dcb0f2f8684ef110d9cc72))
* **containers:** hash nkit digests on a worker ([#1657](https://github.com/rom-weaver/rom-weaver/issues/1657)) ([223dd75](https://github.com/rom-weaver/rom-weaver/commit/223dd75c929050613db8ef9de0ac042747aff357))
* **trim:** check archive members before extracting them ([#1640](https://github.com/rom-weaver/rom-weaver/issues/1640)) ([ba4d40b](https://github.com/rom-weaver/rom-weaver/commit/ba4d40b36cc04f38a73afdd4ce49e1c26aeb778d))
* **trim:** read discs inside nested archives without extracting them ([#1651](https://github.com/rom-weaver/rom-weaver/issues/1651)) ([f1771e3](https://github.com/rom-weaver/rom-weaver/commit/f1771e375623ea6c6214d8bc49a8d6baca03c57a))
* **webapp:** drop workflow code from home load ([#1556](https://github.com/rom-weaver/rom-weaver/issues/1556)) ([349d1b9](https://github.com/rom-weaver/rom-weaver/commit/349d1b97d12e8f5f26e05f6ece0874c36bff7a83))
* **webapp:** serve precached routes cache-first from a complete offline copy ([#1557](https://github.com/rom-weaver/rom-weaver/issues/1557)) ([919bd08](https://github.com/rom-weaver/rom-weaver/commit/919bd0836fd82aa7afca907cc8d10d816720c4f7))
* **webapp:** warm identify packs before emulator cores ([#1558](https://github.com/rom-weaver/rom-weaver/issues/1558)) ([ebfc438](https://github.com/rom-weaver/rom-weaver/commit/ebfc438b3a04335988b021c0dd037af616de292a))

### Documentation

* expand workflow markdown guides ([#1574](https://github.com/rom-weaver/rom-weaver/issues/1574)) ([502a56f](https://github.com/rom-weaver/rom-weaver/commit/502a56f2f5d4e1e5e7223f892739b2156a222c57))
* **formats:** note verified PBP boot in emulator support ([#1596](https://github.com/rom-weaver/rom-weaver/issues/1596)) ([b79e0fd](https://github.com/rom-weaver/rom-weaver/commit/b79e0fd337d745921bff4392e1f75b29acec8068))
* shorten page titles over 70 characters ([#1552](https://github.com/rom-weaver/rom-weaver/issues/1552)) ([61f3088](https://github.com/rom-weaver/rom-weaver/commit/61f308879aa8fe3b8c1365c23c0c68a7e2dd4f83))
* state that the offline copy includes every emulator core ([#1568](https://github.com/rom-weaver/rom-weaver/issues/1568)) ([dc113b5](https://github.com/rom-weaver/rom-weaver/commit/dc113b5e343fb01ec335c7fdba573ad4a8c0b8d1))
* **webapp:** correct the tab href comment ([#1580](https://github.com/rom-weaver/rom-weaver/issues/1580)) ([5bb9232](https://github.com/rom-weaver/rom-weaver/commit/5bb9232026625fe1d6c29ebb340853b48dedb71c))
* **webapp:** date docs pages in JSON-LD ([#1644](https://github.com/rom-weaver/rom-weaver/issues/1644)) ([58009ed](https://github.com/rom-weaver/rom-weaver/commit/58009edc3918f32141b833d5336f2481ba711776))

### Developer Experience

* drop outdated vitest worktree-name rule ([#1551](https://github.com/rom-weaver/rom-weaver/issues/1551)) ([acbd30a](https://github.com/rom-weaver/rom-weaver/commit/acbd30afdde01f5ab6f9d08fa6098510d56d04b2))
* show weekly unique visitors in the traffic report ([#1617](https://github.com/rom-weaver/rom-weaver/issues/1617)) ([8174a31](https://github.com/rom-weaver/rom-weaver/commit/8174a3184aa97cdd6fc45d15647b0c300288f04f))

### Dependencies

* bump lzma-rust2 from 0.23.0 to 0.24.0 ([#1626](https://github.com/rom-weaver/rom-weaver/issues/1626)) ([0b0d5c2](https://github.com/rom-weaver/rom-weaver/commit/0b0d5c22b1ef152e3e57ad74782b55787e1da23e))
* bump oxlint from 1.89.0 to 1.90.0 in the root-npm group ([#1623](https://github.com/rom-weaver/rom-weaver/issues/1623)) ([36e9ce9](https://github.com/rom-weaver/rom-weaver/commit/36e9ce93184df9ad2f53f8ec64085ca055ddee51))
* bump serialize-javascript from 7.0.5 to 7.1.4 in /packages/rom-weaver-webapp ([#1548](https://github.com/rom-weaver/rom-weaver/issues/1548)) ([bbd9746](https://github.com/rom-weaver/rom-weaver/commit/bbd97466cfb33d234319beea22e7d0e3cd699eb0))
* bump taiki-e/install-action from 2.87.31 to 2.88.1 in the actions group ([#1628](https://github.com/rom-weaver/rom-weaver/issues/1628)) ([48b0008](https://github.com/rom-weaver/rom-weaver/commit/48b0008b85c4a9e2d3ad67dc983be009232dea05))
* bump the linting group in /packages/rom-weaver-webapp with 4 updates ([#1624](https://github.com/rom-weaver/rom-weaver/issues/1624)) ([c919df6](https://github.com/rom-weaver/rom-weaver/commit/c919df6206a11e22d8254b7904067646a1978175))
* bump the other-webapp group across 1 directory with 12 updates ([#1549](https://github.com/rom-weaver/rom-weaver/issues/1549)) ([d0bb439](https://github.com/rom-weaver/rom-weaver/commit/d0bb439876e0a2ebb9f12d980b06d8368e392cd1))
* bump the other-webapp group in /packages/rom-weaver-webapp with 9 updates ([#1627](https://github.com/rom-weaver/rom-weaver/issues/1627)) ([46693b0](https://github.com/rom-weaver/rom-weaver/commit/46693b07b9a81e134cacb103a8fe6b290cd13279))
* bump the rust-dependencies group with 3 updates ([#1625](https://github.com/rom-weaver/rom-weaver/issues/1625)) ([2bd17b1](https://github.com/rom-weaver/rom-weaver/commit/2bd17b1ea2d0ec6ba2c434225e209ae3f76ad0f6))
* patch re2js and rustls advisories and CodeQL regex alerts ([#1599](https://github.com/rom-weaver/rom-weaver/issues/1599)) ([f2c7ee7](https://github.com/rom-weaver/rom-weaver/commit/f2c7ee728eae319dc8b7b210cac1e0bcc1a98ca2))

<details>
<summary>Internal</summary>

* add exhaustive apply matrix harnesses and fixtures ([#1588](https://github.com/rom-weaver/rom-weaver/issues/1588)) ([dc2c030](https://github.com/rom-weaver/rom-weaver/commit/dc2c0300496359209854b36a51721e6ee10de468))
* **apply-matrix:** add CLI and webapp apply, create, trim, compress and extract matrices ([#1616](https://github.com/rom-weaver/rom-weaver/issues/1616)) ([1d661d4](https://github.com/rom-weaver/rom-weaver/commit/1d661d46c97e3ba115ee7be6f76d7ede3391af96))
* **classify:** run only repo lint for scheduled-only CI helper changes ([#1671](https://github.com/rom-weaver/rom-weaver/issues/1671)) ([1abd518](https://github.com/rom-weaver/rom-weaver/commit/1abd5180130d32eca13bb3901a95fdd573ff89c8))
* **cli:** fix case and path tests on macOS, Windows ([#1666](https://github.com/rom-weaver/rom-weaver/issues/1666)) ([05424fb](https://github.com/rom-weaver/rom-weaver/commit/05424fb42f10b0d55d6574e05506ccc981311e02))
* **cli:** fix macOS and Windows test failures ([#1665](https://github.com/rom-weaver/rom-weaver/issues/1665)) ([1598037](https://github.com/rom-weaver/rom-weaver/commit/15980377d9863a6bdd098ca179f955e636632102))
* **cli:** gate format coverage on the registries ([#1550](https://github.com/rom-weaver/rom-weaver/issues/1550)) ([a45d6e5](https://github.com/rom-weaver/rom-weaver/commit/a45d6e5f16452d846e7e3c2456cb57850de8d75c))
* drop asset size budgets and run Windows tests nightly ([#1606](https://github.com/rom-weaver/rom-weaver/issues/1606)) ([fea04d9](https://github.com/rom-weaver/rom-weaver/commit/fea04d95ebad3ffc6a732a135cfcdd438ada67af))
* gate Lighthouse agentic browsing audits ([#1645](https://github.com/rom-weaver/rom-weaver/issues/1645)) ([5482299](https://github.com/rom-weaver/rom-weaver/commit/5482299819a6174503f34eecb0901d6a975c9b8b))
* guard perf and run nightlies on release prs ([#1659](https://github.com/rom-weaver/rom-weaver/issues/1659)) ([012bdf6](https://github.com/rom-weaver/rom-weaver/commit/012bdf6c1ce4faa91fb47bdc914b7f94f35edb1f))
* **patches:** drop unreachable IPS32 probe branch ([#1618](https://github.com/rom-weaver/rom-weaver/issues/1618)) ([f6f2925](https://github.com/rom-weaver/rom-weaver/commit/f6f2925664dbc2eeefbecf821fa9cd25b55af954))
* **pbp:** verify real browser boot ([#1537](https://github.com/rom-weaver/rom-weaver/issues/1537)) ([09de1d3](https://github.com/rom-weaver/rom-weaver/commit/09de1d3748b87329e6067f9dbcbcf645d30cb3ba))
* pin the mise version CI installs ([#1604](https://github.com/rom-weaver/rom-weaver/issues/1604)) ([04bdbe0](https://github.com/rom-weaver/rom-weaver/commit/04bdbe074fc062ed2d13b7b2cd509f0a7f2d9eee))
* prune stale cargo targets in setup-worktree ([#1607](https://github.com/rom-weaver/rom-weaver/issues/1607)) ([781558a](https://github.com/rom-weaver/rom-weaver/commit/781558a0ef307d96e0c9d582281015d525b29143))
* raise local sccache size to 60 GiB ([#1605](https://github.com/rom-weaver/rom-weaver/issues/1605)) ([1d0a2e3](https://github.com/rom-weaver/rom-weaver/commit/1d0a2e30316389bf13799697922b719c62776282))
* **release:** overlap publish builds and skip moot semver checks ([#1670](https://github.com/rom-weaver/rom-weaver/issues/1670)) ([c179399](https://github.com/rom-weaver/rom-weaver/commit/c1793997d1251a80788fe536136083dd04cbf43a))
* **release:** reuse the release pull request's CLI binaries ([#1672](https://github.com/rom-weaver/rom-weaver/issues/1672)) ([75ef420](https://github.com/rom-weaver/rom-weaver/commit/75ef420a77360c0ca073a0d643e3c7bb839a2836))
* **release:** speed up release PR refresh and publish ([#1668](https://github.com/rom-weaver/rom-weaver/issues/1668)) ([e10a3a2](https://github.com/rom-weaver/rom-weaver/commit/e10a3a21b1cd79bba888c4126e69ffc044b0e22f))
* **release:** verify the reused WASM artifact's provenance ([#1673](https://github.com/rom-weaver/rom-weaver/issues/1673)) ([08ede80](https://github.com/rom-weaver/rom-weaver/commit/08ede806a4c6f1dc976b19e0ae64417cf31f7aa1))
* report pull request merge conflicts ([#1546](https://github.com/rom-weaver/rom-weaver/issues/1546)) ([2bb4731](https://github.com/rom-weaver/rom-weaver/commit/2bb473132a93573ae6a1ee73e258a60560f0a2e5))
* rerun runs whose jobs lost their runner ([#1663](https://github.com/rom-weaver/rom-weaver/issues/1663)) ([8d72e6a](https://github.com/rom-weaver/rom-weaver/commit/8d72e6aa5d6fffbf4493f89090b672ba5235d4e7))
* retry apt installs in CI setup ([#1662](https://github.com/rom-weaver/rom-weaver/issues/1662)) ([3596620](https://github.com/rom-weaver/rom-weaver/commit/35966209a93c950e2d77e01a5080ed7883eb4e15))
* select only work changed since the last green push of a pull request ([#1608](https://github.com/rom-weaver/rom-weaver/issues/1608)) ([b06cad9](https://github.com/rom-weaver/rom-weaver/commit/b06cad9c234b4b27bd2da42e83ca103ba8fb0dc2))
* shrink dev builds and test binaries for worktrees ([#1601](https://github.com/rom-weaver/rom-weaver/issues/1601)) ([d827c7f](https://github.com/rom-weaver/rom-weaver/commit/d827c7f92bcde7aa2b3c9109d041fbc9b5ab7327))
* skip advisory quality signals on release PRs ([#1667](https://github.com/rom-weaver/rom-weaver/issues/1667)) ([b58ca17](https://github.com/rom-weaver/rom-weaver/commit/b58ca17ca5bed268b62682b4f2830f91316eee63))
* speed up parity and track nightly failures ([#1669](https://github.com/rom-weaver/rom-weaver/issues/1669)) ([769b52d](https://github.com/rom-weaver/rom-weaver/commit/769b52dcf671adbf818a908ea3b961c2b2c74dc9))
* **webapp:** cover the shutdown self-exit, recheck slices and boot wait ([#1581](https://github.com/rom-weaver/rom-weaver/issues/1581)) ([2aca04d](https://github.com/rom-weaver/rom-weaver/commit/2aca04d1affca7cb787ff9ba975645c3e6b7a384))
* **webapp:** fail the build when agent discovery routes lack a Function ([#1655](https://github.com/rom-weaver/rom-weaver/issues/1655)) ([1120af6](https://github.com/rom-weaver/rom-weaver/commit/1120af6629a7a92c97098ca73e9fca5a327c9f68))
* **webapp:** log weave OPFS cleanup for a WebKit flake ([#1619](https://github.com/rom-weaver/rom-weaver/issues/1619)) ([60452e0](https://github.com/rom-weaver/rom-weaver/commit/60452e0ef8aa36e1b2195cd9508aea3bd8365afe))
* **webapp:** name the resource in E2E console errors ([#1569](https://github.com/rom-weaver/rom-weaver/issues/1569)) ([952b428](https://github.com/rom-weaver/rom-weaver/commit/952b428a471db80f4db30962362310d2cd31d2c8))
* **webapp:** remove stray test diagnostics ([#1653](https://github.com/rom-weaver/rom-weaver/issues/1653)) ([61b9e24](https://github.com/rom-weaver/rom-weaver/commit/61b9e24c185b8ebc106660d74b34f5c699eaffff))
* **webapp:** settle the icon render before capturing it ([#1572](https://github.com/rom-weaver/rom-weaver/issues/1572)) ([915e061](https://github.com/rom-weaver/rom-weaver/commit/915e06190bb59f428502aed94eb9426623d20018))
* **webapp:** wait for the staged trim title ([#1555](https://github.com/rom-weaver/rom-weaver/issues/1555)) ([f747e3e](https://github.com/rom-weaver/rom-weaver/commit/f747e3eb154a71f269e7b4da7cde9304b7c868dc))
</details>
</details>

## [0.23.0](https://github.com/rom-weaver/rom-weaver/releases/tag/v0.23.0) (2026-10-28)

### Highlights

#### Breaking changes

* Rust library users must update: the `rom-weaver-core` N64 byte-order type is now `N64ByteOrder` (replacing `PatchInputN64ByteOrder`), and `rom-weaver-cli` probe and identify commands take their archive selection options through one shared field; command-line flags and JSON output are unchanged (#1372, #1371)

#### New features

* Build an `.m3u` playlist for multi-disc games with the new `playlist` command, ordering discs from names like `Disc 1` and optionally bundling them into a ZIP ([#1283](https://github.com/rom-weaver/rom-weaver/issues/1283))
* Drop a save file on the home page to open it in Test, or restore a Saves & storage backup without typing the ROM's SHA-1 ([#1327](https://github.com/rom-weaver/rom-weaver/issues/1327))
* Keep weave cheats as separate toggleable IPS steps when exporting, instead of merging them into one patch ([#1331](https://github.com/rom-weaver/rom-weaver/issues/1331))
* Extract split WBFS sets (`.wbfs` plus `.wbf1`, `.wbf2`, ...) in the browser ([#1305](https://github.com/rom-weaver/rom-weaver/issues/1305))
* Extract CSO v1 and v2 (deflate, LZ4, raw blocks) and GameCube CISO images (#1271, #1287, #1286)
* See what changed since your last visit, with release dates on the What's new page (#1269, #1351)

#### Improvements

* Apply UPS, DLDI, SOLID, BSP and RUP patches to read-only inputs, and apply reverse UPS patches in the browser (#1432, #1469)
* Apply sparse PPF, PMSR, PAT and APS patches and HDiffPatch patches with much less memory by streaming instead of buffering whole files (#1423, #1418)
* Create CHDs with the vendored writer and match chdman for CD and GD-ROM pregaps, padding and mixed-size tracks (#1309, #1312, #1311, #1315)
* Large disc images no longer exhaust memory on iOS tabs, and dropping many files at once no longer crashes the page (#1431, #1317)
* Hash small files faster by skipping threads ([#1386](https://github.com/rom-weaver/rom-weaver/issues/1386))

#### Fixes

* Stop compress and extract cleanly on Ctrl-C, and keep the original file when `compress --force` stops early (#1391, #1394)
* Keep Unicode and legacy-encoded archive member names intact on extract (#1334, #1341)
* Extract 7z and RVZ images within the 1 GiB browser memory limit, and fix 7z folders that read past a full buffer (#1336, #1338)
* Keep NFS companion files during Apply and loose GDI track groups, and extract LZ4 stream payloads (#1466, #1462, #1468)
* Refuse multi-disc PBP extracts before writing any disc ([#1398](https://github.com/rom-weaver/rom-weaver/issues/1398))
* Accept size-only patches on headered ROMs and keep the ROM extension on dotted file names in Apply (#1344, #1343)
* Report a full browser storage quota as an out-of-space error ([#1345](https://github.com/rom-weaver/rom-weaver/issues/1345))

### ⚠ BREAKING CHANGES

* **core:** unify N64 byte order into one core type ([#1372](https://github.com/rom-weaver/rom-weaver/issues/1372))
* **cli:** share archive selection args between probe and identify ([#1371](https://github.com/rom-weaver/rom-weaver/issues/1371))

<details>
<summary>All changes</summary>

[Compare v0.22.2...v0.23.0](https://github.com/rom-weaver/rom-weaver/compare/v0.22.2...v0.23.0)

### Features

* add an M3U playlist tool for multi-disc games ([#1283](https://github.com/rom-weaver/rom-weaver/issues/1283)) ([b9ae2f9](https://github.com/rom-weaver/rom-weaver/commit/b9ae2f9688492898a3cc66e88edec612d4833700))
* **chd:** report create mode from Rust and drop TS byte-inference ([#1376](https://github.com/rom-weaver/rom-weaver/issues/1376)) ([9af5490](https://github.com/rom-weaver/rom-weaver/commit/9af5490949a06b8c774fe310f1b084cf5e79cb5e))
* **containers:** extract GameCube CISO images ([#1286](https://github.com/rom-weaver/rom-weaver/issues/1286)) ([964acbc](https://github.com/rom-weaver/rom-weaver/commit/964acbc576704921d850e31546ab197822891833))
* **containers:** read CSO v1 deflate images ([#1271](https://github.com/rom-weaver/rom-weaver/issues/1271)) ([cdac8e9](https://github.com/rom-weaver/rom-weaver/commit/cdac8e990171c4a7beb5e7ecdf1ede00bb09c063))
* **containers:** read maxcso CSO v2 deflate, LZ4, and raw blocks ([#1287](https://github.com/rom-weaver/rom-weaver/issues/1287)) ([aece584](https://github.com/rom-weaver/rom-weaver/commit/aece584ebb73aa2a48e6542a4a5ee40e30efd5da))
* **webapp:** extract split WBFS sets in the browser ([#1305](https://github.com/rom-weaver/rom-weaver/issues/1305)) ([4788c4b](https://github.com/rom-weaver/rom-weaver/commit/4788c4b761b9833635ca1e94cf516bfd50b09ce9))
* **webapp:** import saves dropped on the home page ([#1327](https://github.com/rom-weaver/rom-weaver/issues/1327)) ([5f9348d](https://github.com/rom-weaver/rom-weaver/commit/5f9348d1ef86332c064ecd0f64ef2645a36810ed))
* **webapp:** keep weave cheats toggleable [[#1330](https://github.com/rom-weaver/rom-weaver/issues/1330)] ([#1331](https://github.com/rom-weaver/rom-weaver/issues/1331)) ([9c9bdb5](https://github.com/rom-weaver/rom-weaver/commit/9c9bdb5fca27040a2373980618d556777dfaface))
* **webapp:** show what changed since last visit ([#1269](https://github.com/rom-weaver/rom-weaver/issues/1269)) ([96d0622](https://github.com/rom-weaver/rom-weaver/commit/96d06228582db04226e750969370b0c7d2fe2c32))

### User Experience

* **chd:** create CHDs with the vendored chd-rs writer ([#1309](https://github.com/rom-weaver/rom-weaver/issues/1309)) ([4c92947](https://github.com/rom-weaver/rom-weaver/commit/4c92947d174e8cb3df416067c338c9b298ad8c8a))
* **webapp:** fold guide step text behind More on phones ([#1424](https://github.com/rom-weaver/rom-weaver/issues/1424)) ([4e677d6](https://github.com/rom-weaver/rom-weaver/commit/4e677d65ba233bc9dba4b1df5a69edecdafffd11))
* **webapp:** link CHD and RVZ guides from extract and home ([#1421](https://github.com/rom-weaver/rom-weaver/issues/1421)) ([01c4235](https://github.com/rom-weaver/rom-weaver/commit/01c423570baf8b824c3f6c18e22172e3bb56487d))
* **webapp:** put console actions beside close ([#1310](https://github.com/rom-weaver/rom-weaver/issues/1310)) ([d8e39d5](https://github.com/rom-weaver/rom-weaver/commit/d8e39d5ebd6829f254de2eb3acbe86d38d9b57ff))
* **webapp:** show a pending card while practice files load ([#1382](https://github.com/rom-weaver/rom-weaver/issues/1382)) ([59e046d](https://github.com/rom-weaver/rom-weaver/commit/59e046dd0cb5beae1e78527334a5d1f6859c9177))
* **webapp:** show release dates on the What's new page ([#1351](https://github.com/rom-weaver/rom-weaver/issues/1351)) ([dcf7f29](https://github.com/rom-weaver/rom-weaver/commit/dcf7f29758d1cae9b67c18d94a2b1e9e73b47c4c))

### Bug Fixes

* **apply:** accept size-only patches on headered ROMs ([#1344](https://github.com/rom-weaver/rom-weaver/issues/1344)) ([c8eed07](https://github.com/rom-weaver/rom-weaver/commit/c8eed0712cb29ee4f74f670a04deccd9f31d3c00))
* **apply:** accept the bare member file for patch-level target.member weaves ([#1280](https://github.com/rom-weaver/rom-weaver/issues/1280)) ([a869283](https://github.com/rom-weaver/rom-weaver/commit/a8692831174ce5bbf5e1dac9dbc3f53e05ecdc90))
* **apply:** clearer no-ROM error, PPF undo mismatch warning, quiet picker cancel ([#1321](https://github.com/rom-weaver/rom-weaver/issues/1321)) ([bcd746a](https://github.com/rom-weaver/rom-weaver/commit/bcd746acdb7b23ca99cc9fd448a5e483118373ad))
* **apply:** keep rom extension on dotted names ([#1343](https://github.com/rom-weaver/rom-weaver/issues/1343)) ([ca8bee4](https://github.com/rom-weaver/rom-weaver/commit/ca8bee4c3e507b28f1f084d4fe9f3a8666045aa4))
* **apply:** repair disc exports and lookup escape ([#1335](https://github.com/rom-weaver/rom-weaver/issues/1335)) ([d4b2fcc](https://github.com/rom-weaver/rom-weaver/commit/d4b2fcc40b09a8ec36ebc0d204b9e5cc362de214))
* browser min zstd level and RVZ open error path leak ([#1319](https://github.com/rom-weaver/rom-weaver/issues/1319)) ([caaa8e7](https://github.com/rom-weaver/rom-weaver/commit/caaa8e7352bd9ccae27b71433f365493e00c4e2f))
* **bsp:** reject unsupported interactive menus ([#1471](https://github.com/rom-weaver/rom-weaver/issues/1471)) ([a27f6b1](https://github.com/rom-weaver/rom-weaver/commit/a27f6b11ad94e18061658b8258142de44f936b9f))
* **chd:** match chdman for mixed-size cds and gd mode2 ([#1315](https://github.com/rom-weaver/rom-weaver/issues/1315)) ([7463ba0](https://github.com/rom-weaver/rom-weaver/commit/7463ba053e10f278a90f740bfc7ac64b49960c1d))
* **chd:** pad gd-rom tracks like chdman ([#1311](https://github.com/rom-weaver/rom-weaver/issues/1311)) ([897059e](https://github.com/rom-weaver/rom-weaver/commit/897059e88abb46c5510878c32a050bed2ff227e9))
* **chd:** place cd and gd pregaps like chdman ([#1312](https://github.com/rom-weaver/rom-weaver/issues/1312)) ([94af95e](https://github.com/rom-weaver/rom-weaver/commit/94af95ef8356a1f5268bf85366f4769a5babea7b))
* **chd:** preserve CHD media and codecs ([#1353](https://github.com/rom-weaver/rom-weaver/issues/1353)) ([efd26f0](https://github.com/rom-weaver/rom-weaver/commit/efd26f01d2949f7f74b43bdb86671f152c444f0a))
* classify malformed patch failures ([#1463](https://github.com/rom-weaver/rom-weaver/issues/1463)) ([461dea6](https://github.com/rom-weaver/rom-weaver/commit/461dea67e32f3a132b4368e328ed4796f3395929))
* **cli:** correct noninteractive tui guidance ([#1460](https://github.com/rom-weaver/rom-weaver/issues/1460)) ([317aaf7](https://github.com/rom-weaver/rom-weaver/commit/317aaf79985f44b81e195e323a49b7c8d60431c9))
* **cli:** emit weaves for wrapped dcp patches ([#1478](https://github.com/rom-weaver/rom-weaver/issues/1478)) ([1bb342d](https://github.com/rom-weaver/rom-weaver/commit/1bb342d904223d6991091e4dbbd22525b4e7c7f5))
* **cli:** explain explicit .bin output ([#1472](https://github.com/rom-weaver/rom-weaver/issues/1472)) ([1ca985b](https://github.com/rom-weaver/rom-weaver/commit/1ca985bd22b35e029adb961faadc8a0c9796b2ad))
* **cli:** reject database cheats for dcp ([#1473](https://github.com/rom-weaver/rom-weaver/issues/1473)) ([2498529](https://github.com/rom-weaver/rom-weaver/commit/249852914f440075079611b01981644817aa557c))
* **cli:** reject hard-linked save outputs and dedupe CLI helpers ([#1373](https://github.com/rom-weaver/rom-weaver/issues/1373)) ([63f81fa](https://github.com/rom-weaver/rom-weaver/commit/63f81fa378f11772ff2ae49b629d208a48f303ab))
* **cli:** reject unsupported dcp checksum guards ([#1475](https://github.com/rom-weaver/rom-weaver/issues/1475)) ([477aa4a](https://github.com/rom-weaver/rom-weaver/commit/477aa4a4dc45a901c115f1fc99a987c1bc63aa6a))
* **cli:** show the checksum thread plan that runs ([#1403](https://github.com/rom-weaver/rom-weaver/issues/1403)) ([49367b9](https://github.com/rom-weaver/rom-weaver/commit/49367b9296b38aff7477a3e01d4f55acb58b8646))
* **containers:** extract lz4 stream payloads ([#1468](https://github.com/rom-weaver/rom-weaver/issues/1468)) ([c02afa8](https://github.com/rom-weaver/rom-weaver/commit/c02afa8b7942a954d39b6ca9c762c92955b51a9a))
* **containers:** fit 7z and RVZ LZMA decoders in 1 GiB browser memory ([#1336](https://github.com/rom-weaver/rom-weaver/issues/1336)) ([769297a](https://github.com/rom-weaver/rom-weaver/commit/769297ab9ffcc07cf3e995040a3de2646e40c03e))
* **containers:** read 7z folders after a full buffer ([#1338](https://github.com/rom-weaver/rom-weaver/issues/1338)) ([59df458](https://github.com/rom-weaver/rom-weaver/commit/59df4584aea61de49b009538b2b1acd62719b33d))
* **containers:** refuse multi-disc PBP extracts before writing any disc ([#1398](https://github.com/rom-weaver/rom-weaver/issues/1398)) ([a2c0342](https://github.com/rom-weaver/rom-weaver/commit/a2c03420d2a3ddf37cde04c4275649b21213bfe7))
* **containers:** stop compress and extract on Ctrl-C ([#1391](https://github.com/rom-weaver/rom-weaver/issues/1391)) ([76d49b7](https://github.com/rom-weaver/rom-weaver/commit/76d49b7226dc7c05c900fd6ee415b5304543c520))
* **create:** handle compressed and nested inputs ([#1333](https://github.com/rom-weaver/rom-weaver/issues/1333)) ([e77781c](https://github.com/rom-weaver/rom-weaver/commit/e77781c259e7b5ba27cf03ab4206941fb085ef7e))
* **create:** hide patch formats that cannot represent the selected files ([#1325](https://github.com/rom-weaver/rom-weaver/issues/1325)) ([cddd2bf](https://github.com/rom-weaver/rom-weaver/commit/cddd2bf00bf70797cad8b329ea3a5c8fb10c3a0c))
* exclude pmsr for shrinking targets ([#1477](https://github.com/rom-weaver/rom-weaver/issues/1477)) ([ad21c64](https://github.com/rom-weaver/rom-weaver/commit/ad21c64a98c8f5fbc0d8f20785b4d4cb9b365394))
* **extract:** decode legacy archive member names ([#1341](https://github.com/rom-weaver/rom-weaver/issues/1341)) ([d724fcc](https://github.com/rom-weaver/rom-weaver/commit/d724fccfe193bc1f460d0463dd3e1d8e71a666a5))
* **extract:** preserve Unicode filenames ([#1334](https://github.com/rom-weaver/rom-weaver/issues/1334)) ([918b84f](https://github.com/rom-weaver/rom-weaver/commit/918b84f900b0463229c8812f2158bc9cf77927a3))
* keep the original file when compress --force stops early ([#1394](https://github.com/rom-weaver/rom-weaver/issues/1394)) ([3e08a00](https://github.com/rom-weaver/rom-weaver/commit/3e08a006f8ed588c28206dbedb338fffea305e09))
* **patches:** accept APS-GBA records past source EOF in the in-memory path ([#1433](https://github.com/rom-weaver/rom-weaver/issues/1433)) ([a7a45a9](https://github.com/rom-weaver/rom-weaver/commit/a7a45a9481be9727e32210389295b8fc68bd45ae))
* **patches:** apply UPS, DLDI, SOLID, BSP and RUP patches to read-only inputs ([#1432](https://github.com/rom-weaver/rom-weaver/issues/1432)) ([bad8fe8](https://github.com/rom-weaver/rom-weaver/commit/bad8fe871eab7b3206ed50485bb3e9fecaa91e41))
* **pat:** surface skipped-record warnings ([#1474](https://github.com/rom-weaver/rom-weaver/issues/1474)) ([ef589b3](https://github.com/rom-weaver/rom-weaver/commit/ef589b3637dbcb14fddbbbc86cf55c338a4d923f))
* recommend rvz for split wbfs and refuse partial sets ([#1306](https://github.com/rom-weaver/rom-weaver/issues/1306)) ([d2bd6dd](https://github.com/rom-weaver/rom-weaver/commit/d2bd6dd9d4ab62bea73ce817f3fe73af3606a93c))
* report save integrity failures and reject empty ROMs ([#1322](https://github.com/rom-weaver/rom-weaver/issues/1322)) ([e062c58](https://github.com/rom-weaver/rom-weaver/commit/e062c58b6f0c381d6c6042dc6d915a8e949c8261))
* **rvz:** honor selected block sizes ([#1339](https://github.com/rom-weaver/rom-weaver/issues/1339)) ([e730876](https://github.com/rom-weaver/rom-weaver/commit/e730876415f6318c1f953ed1595bf66da0f6febf))
* **wasm:** report full OPFS storage as ENOSPC ([#1345](https://github.com/rom-weaver/rom-weaver/issues/1345)) ([9a5f93a](https://github.com/rom-weaver/rom-weaver/commit/9a5f93af405f384f5d61d03f11ac541fe8123745))
* **weave:** accept a weave zip whose rom.path is not bundled ([#1284](https://github.com/rom-weaver/rom-weaver/issues/1284)) ([8ea8e42](https://github.com/rom-weaver/rom-weaver/commit/8ea8e4258c4d67d9a7bede3ea46a3c566183b04f))
* **webapp:** accept reverse UPS patches ([#1469](https://github.com/rom-weaver/rom-weaver/issues/1469)) ([af6f034](https://github.com/rom-weaver/rom-weaver/commit/af6f03401752ef0a4633526ed3d38f49620e331d))
* **webapp:** accept SHA-256 and other declared patch input checks in Apply ([#1285](https://github.com/rom-weaver/rom-weaver/issues/1285)) ([fe4955d](https://github.com/rom-weaver/rom-weaver/commit/fe4955d20fd9daa2d15e764ee54f03153d3d14c3))
* **webapp:** block invalid check drafts ([#1355](https://github.com/rom-weaver/rom-weaver/issues/1355)) ([56e9aaa](https://github.com/rom-weaver/rom-weaver/commit/56e9aaa61ae8eae230be58afe73bfb00a7bc2c68))
* **webapp:** block weave export on invalid drafts ([#1357](https://github.com/rom-weaver/rom-weaver/issues/1357)) ([8a95aba](https://github.com/rom-weaver/rom-weaver/commit/8a95aba36ad465af9ba72697e867e4cc9462291f))
* **webapp:** cache every input of multi-file runs ([#1401](https://github.com/rom-weaver/rom-weaver/issues/1401)) ([a20fe4e](https://github.com/rom-weaver/rom-weaver/commit/a20fe4e3cbc3caa63be284711e9d1f0861e4adbf))
* **webapp:** cap concurrent WASM runners so large drops do not crash the page ([#1317](https://github.com/rom-weaver/rom-weaver/issues/1317)) ([d7a31aa](https://github.com/rom-weaver/rom-weaver/commit/d7a31aa726b2247d742ce745bcfe1decdfc3c6bc))
* **webapp:** checksum and identify polish ([#1320](https://github.com/rom-weaver/rom-weaver/issues/1320)) ([d56287d](https://github.com/rom-weaver/rom-weaver/commit/d56287d42232e256cb188d9bc2b76dc2892aa07d))
* **webapp:** correct archive recovery advice ([#1464](https://github.com/rom-weaver/rom-weaver/issues/1464)) ([c800af0](https://github.com/rom-weaver/rom-weaver/commit/c800af035ba2b1827ab00ded078d446df2fc9f12))
* **webapp:** count cheats in apply selection ([#1329](https://github.com/rom-weaver/rom-weaver/issues/1329)) ([5e9a964](https://github.com/rom-weaver/rom-weaver/commit/5e9a9644341f6a6bbf25021e248fcd587d2b4d9e))
* **webapp:** filter formats by prepared ROM size ([#1476](https://github.com/rom-weaver/rom-weaver/issues/1476)) ([ccb01b7](https://github.com/rom-weaver/rom-weaver/commit/ccb01b7971051fc5716246b6364be02758622960))
* **webapp:** flush OPFS adapter writes when closing wasm files ([#1434](https://github.com/rom-weaver/rom-weaver/issues/1434)) ([b7c88c3](https://github.com/rom-weaver/rom-weaver/commit/b7c88c39e256a11d982e3c32182ea26b372e7b19))
* **webapp:** hash weave ROM variants with on-demand checksums ([#1270](https://github.com/rom-weaver/rom-weaver/issues/1270)) ([5c4dfe0](https://github.com/rom-weaver/rom-weaver/commit/5c4dfe0d73be2bea6f629973aa7806e9f6d0ac8d))
* **webapp:** honor patch filename crc32 tokens ([#1274](https://github.com/rom-weaver/rom-weaver/issues/1274)) ([aaf5367](https://github.com/rom-weaver/rom-weaver/commit/aaf53678ddba584f060c282e2e383ec0ada46d83))
* **webapp:** improve shell accessibility and console deep links ([#1316](https://github.com/rom-weaver/rom-weaver/issues/1316)) ([b155255](https://github.com/rom-weaver/rom-weaver/commit/b1552557f65522e832f6fec091280c0c84463a66))
* **webapp:** keep dotted and typed extensions in derived output names ([#1349](https://github.com/rom-weaver/rom-weaver/issues/1349)) ([0488930](https://github.com/rom-weaver/rom-weaver/commit/0488930aa22c3e38ee04a33caf9f491a538b0552))
* **webapp:** keep dotted versions in typed output names ([#1346](https://github.com/rom-weaver/rom-weaver/issues/1346)) ([4df3b0d](https://github.com/rom-weaver/rom-weaver/commit/4df3b0d364abdb1b9695ebc6a9be32f8b1b827cf))
* **webapp:** keep edited checks open as checks arrive ([#1359](https://github.com/rom-weaver/rom-weaver/issues/1359)) ([690513f](https://github.com/rom-weaver/rom-weaver/commit/690513f48b09dbedf12e5a47c61924a4442eebcc))
* **webapp:** keep identify skip on derived files ([#1455](https://github.com/rom-weaver/rom-weaver/issues/1455)) ([e0fa80e](https://github.com/rom-weaver/rom-weaver/commit/e0fa80ebbdba24e8f603dc896426c732cba12dd0))
* **webapp:** keep identify skip when checksumming ([#1458](https://github.com/rom-weaver/rom-weaver/issues/1458)) ([737ca67](https://github.com/rom-weaver/rom-weaver/commit/737ca67b121138fcb8023caa0f547a4ba78e2ceb))
* **webapp:** keep Markdown and schema copies out of search indexes ([#1461](https://github.com/rom-weaver/rom-weaver/issues/1461)) ([028b679](https://github.com/rom-weaver/rom-weaver/commit/028b6790cfbe420db210b146f171b31fd1c6f7e0))
* **webapp:** keep output option labels uncut on phones ([#1365](https://github.com/rom-weaver/rom-weaver/issues/1365)) ([94631ff](https://github.com/rom-weaver/rom-weaver/commit/94631ffdbed4cf846f1e3158716dd636b970ae73))
* **webapp:** keep the log reader's place across tabs and resizes ([#1314](https://github.com/rom-weaver/rom-weaver/issues/1314)) ([167a2a5](https://github.com/rom-weaver/rom-weaver/commit/167a2a5aa519ef3be98f8c30baad3af00950b60c))
* **webapp:** label raw output by what it saves ([#1425](https://github.com/rom-weaver/rom-weaver/issues/1425)) ([1b8a938](https://github.com/rom-weaver/rom-weaver/commit/1b8a938b169c4a1a5a7ce98d06817aafb633ea69))
* **webapp:** list queued boot logs in log reports ([#1402](https://github.com/rom-weaver/rom-weaver/issues/1402)) ([918dea8](https://github.com/rom-weaver/rom-weaver/commit/918dea8649012f5d5f54f2cbcb21765503480f4f))
* **webapp:** name DCP and the CLI when a .dcp is added to browser Apply ([#1279](https://github.com/rom-weaver/rom-weaver/issues/1279)) ([bbcf74f](https://github.com/rom-weaver/rom-weaver/commit/bbcf74fb735fb87c5fcafe84ec32b273a05b6d5b))
* **webapp:** never read a spaced dotted tail as a file extension ([#1350](https://github.com/rom-weaver/rom-weaver/issues/1350)) ([7b85e16](https://github.com/rom-weaver/rom-weaver/commit/7b85e165cac1579831d8b2562dcb29f7d5bf95dc))
* **webapp:** offer CHD for a .bin only on disc content evidence ([#1326](https://github.com/rom-weaver/rom-weaver/issues/1326)) ([048e5dd](https://github.com/rom-weaver/rom-weaver/commit/048e5ddcc46db86c92849dca03695e4b9095bc36))
* **webapp:** preserve clicks while inputs load ([#1436](https://github.com/rom-weaver/rom-weaver/issues/1436)) ([010de61](https://github.com/rom-weaver/rom-weaver/commit/010de61d1128c3a363439b379465c1989763d6d3))
* **webapp:** preserve loose GDI track groups ([#1462](https://github.com/rom-weaver/rom-weaver/issues/1462)) ([2164ced](https://github.com/rom-weaver/rom-weaver/commit/2164ced46ac3f1aac715429081817d5dda22bb1a))
* **webapp:** preserve pending patch order ([#1470](https://github.com/rom-weaver/rom-weaver/issues/1470)) ([c237a6f](https://github.com/rom-weaver/rom-weaver/commit/c237a6f1ecbfc907e9066eb662aebb547822197b))
* **webapp:** preserve unknown patch sizes ([#1354](https://github.com/rom-weaver/rom-weaver/issues/1354)) ([876b3f7](https://github.com/rom-weaver/rom-weaver/commit/876b3f7c588cbb43412b33ca0275a3b5aea2db6a))
* **webapp:** rearm cancelled patch creation ([#1467](https://github.com/rom-weaver/rom-weaver/issues/1467)) ([e724a48](https://github.com/rom-weaver/rom-weaver/commit/e724a480dbd3c6803c53ba0622ed83e7ac600dfa))
* **webapp:** recycle runner on silent proxy poison ([#1459](https://github.com/rom-weaver/rom-weaver/issues/1459)) ([3635d81](https://github.com/rom-weaver/rom-weaver/commit/3635d8134d719ca70c8d44c1ea90ea3b8239a905))
* **webapp:** recycle runner when the proxy is poisoned ([#1456](https://github.com/rom-weaver/rom-weaver/issues/1456)) ([d413c82](https://github.com/rom-weaver/rom-weaver/commit/d413c827850f49badd8585a09a27d076f94289a7))
* **webapp:** refresh ready release details [[#1308](https://github.com/rom-weaver/rom-weaver/issues/1308)] ([#1307](https://github.com/rom-weaver/rom-weaver/issues/1307)) ([1267b24](https://github.com/rom-weaver/rom-weaver/commit/1267b244c8db5308a8a2a79e4f6bb29108af97fe))
* **webapp:** reload into an update on any tab ([#1277](https://github.com/rom-weaver/rom-weaver/issues/1277)) ([8e11820](https://github.com/rom-weaver/rom-weaver/commit/8e118205ba73999917c5b175f11c951dce2b77de))
* **webapp:** remove unlinked OPFS temp files created by 7z compress ([#1318](https://github.com/rom-weaver/rom-weaver/issues/1318)) ([99a5ed7](https://github.com/rom-weaver/rom-weaver/commit/99a5ed7830732791e16a480762ba4755c5b8ba01))
* **webapp:** retain apply while checks settle ([#1352](https://github.com/rom-weaver/rom-weaver/issues/1352)) ([4e9a97c](https://github.com/rom-weaver/rom-weaver/commit/4e9a97cd5dce9c07c7286ea05d802b25dcff4201))
* **webapp:** retain nfs companions during apply ([#1466](https://github.com/rom-weaver/rom-weaver/issues/1466)) ([417fc51](https://github.com/rom-weaver/rom-weaver/commit/417fc51ac5c400071bfc7cac8957d1fd86e0508b))
* **webapp:** retire finished apply output when the cheat list changes ([#1323](https://github.com/rom-weaver/rom-weaver/issues/1323)) ([30ef4ce](https://github.com/rom-weaver/rom-weaver/commit/30ef4cee169ce9a7f9d49215c90166c0859f8ad6))
* **webapp:** sanitize typed output file names ([#1342](https://github.com/rom-weaver/rom-weaver/issues/1342)) ([914d552](https://github.com/rom-weaver/rom-weaver/commit/914d552ebe3ec317954765033be47eebdde0fa0f))
* **webapp:** sharpen homepage search metadata and add sitemap dates ([#1465](https://github.com/rom-weaver/rom-weaver/issues/1465)) ([86ae374](https://github.com/rom-weaver/rom-weaver/commit/86ae374db7cbc9a246ed2f7fd16fe1e6d42835b9))
* **webapp:** show a validation-blocked Apply as disabled with a reason ([#1288](https://github.com/rom-weaver/rom-weaver/issues/1288)) ([bd97441](https://github.com/rom-weaver/rom-weaver/commit/bd974415c578adf68e7f15c1cd5dd8082a6ec3f9))
* **webapp:** show an on-page error when a weave drop cannot be read ([#1324](https://github.com/rom-weaver/rom-weaver/issues/1324)) ([c3b0abb](https://github.com/rom-weaver/rom-weaver/commit/c3b0abb30c652636e8248c0bdc1c6fa7273a6f09))
* **webapp:** show DVD codecs for UDF ISO inputs ([#1363](https://github.com/rom-weaver/rom-weaver/issues/1363)) ([0f5e806](https://github.com/rom-weaver/rom-weaver/commit/0f5e806212124e5bcb4cbe13fdd23482af8919e7))
* **webapp:** stack download button on phones ([#1437](https://github.com/rom-weaver/rom-weaver/issues/1437)) ([44f7b79](https://github.com/rom-weaver/rom-weaver/commit/44f7b79586e3a1db3b5279d8071956cc02c4d939))
* **webapp:** stage a ROM dropped with its weave ([#1273](https://github.com/rom-weaver/rom-weaver/issues/1273)) ([a1e2059](https://github.com/rom-weaver/rom-weaver/commit/a1e2059fd2655ad2593a9da09c3c61bc4885b53f))
* **webapp:** stop large discs exhausting iOS tab memory ([#1431](https://github.com/rom-weaver/rom-weaver/issues/1431)) ([b97392a](https://github.com/rom-weaver/rom-weaver/commit/b97392acbc83ea47195b049ff242d890b614f8a2))
* **webapp:** use automatic name after clearing output ([#1347](https://github.com/rom-weaver/rom-weaver/issues/1347)) ([f1e9233](https://github.com/rom-weaver/rom-weaver/commit/f1e923306b92795ed6027bf8a4fa8d1300f820cb))

### Accessibility

* **webapp:** make heading actions easier to tap ([#1340](https://github.com/rom-weaver/rom-weaver/issues/1340)) ([e08c105](https://github.com/rom-weaver/rom-weaver/commit/e08c105e59614601b7b91f8d67f3e7508174682f))

### Performance Improvements

* **chd:** share the parsed hunk map across decode workers ([#1405](https://github.com/rom-weaver/rom-weaver/issues/1405)) ([a282839](https://github.com/rom-weaver/rom-weaver/commit/a282839847f74452745bfdbe7a0e3c3b2bf9ebc4))
* **checksum:** hash small files without threads ([#1386](https://github.com/rom-weaver/rom-weaver/issues/1386)) ([0923157](https://github.com/rom-weaver/rom-weaver/commit/09231579c1f5926b6df95d806fabd41db4799b36))
* **checksum:** parse identify packs without per-hash hex strings ([#1392](https://github.com/rom-weaver/rom-weaver/issues/1392)) ([fa38aa4](https://github.com/rom-weaver/rom-weaver/commit/fa38aa4dc2aca3271f3992a06a9b9323c8fa0e8f))
* **checksum:** retune the wasm hashing cut-offs ([#1396](https://github.com/rom-weaver/rom-weaver/issues/1396)) ([a34dc4a](https://github.com/rom-weaver/rom-weaver/commit/a34dc4a05bf9a469667f12bd65b40c85786f1654))
* **containers:** read the CSO block index once per extract ([#1407](https://github.com/rom-weaver/rom-weaver/issues/1407)) ([90a936b](https://github.com/rom-weaver/rom-weaver/commit/90a936b353b1435b73b814b264cd45371c34267c))
* **containers:** size the nod group cache to the read-ahead window ([#1408](https://github.com/rom-weaver/rom-weaver/issues/1408)) ([313b7f0](https://github.com/rom-weaver/rom-weaver/commit/313b7f0c7c82db49d32ef09319178c26458a8a94))
* **dcp:** stream untouched files when rebuilding GD-ROM tracks ([#1406](https://github.com/rom-weaver/rom-weaver/issues/1406)) ([51d8f54](https://github.com/rom-weaver/rom-weaver/commit/51d8f5485eb8a04bf2dd022a565995b30e66b8b0))
* **patches:** bound prepared writes for record-based patch formats ([#1419](https://github.com/rom-weaver/rom-weaver/issues/1419)) ([ed7ef3b](https://github.com/rom-weaver/rom-weaver/commit/ed7ef3b937e24dd3b7a6976182b77e5759a35cb7))
* **patches:** stream HDiffPatch output instead of buffering the target ([#1418](https://github.com/rom-weaver/rom-weaver/issues/1418)) ([ffc163c](https://github.com/rom-weaver/rom-weaver/commit/ffc163ca0d9faf3f1daad77f1ba17b1c9cc936fc))
* **patches:** stream sparse PPF, PMSR, PAT and APS patches instead of buffering the input ([#1423](https://github.com/rom-weaver/rom-weaver/issues/1423)) ([b2479fb](https://github.com/rom-weaver/rom-weaver/commit/b2479fb6e97dd5e36c3883d40563935608fa7ae9))
* **webapp:** arm wasm thread slots on first spawn ([#1397](https://github.com/rom-weaver/rom-weaver/issues/1397)) ([66f7607](https://github.com/rom-weaver/rom-weaver/commit/66f7607a61bba1d2bb58fb2991a0a7c67d49a643))
* **webapp:** cache dropped-file reads per run ([#1387](https://github.com/rom-weaver/rom-weaver/issues/1387)) ([1f504a2](https://github.com/rom-weaver/rom-weaver/commit/1f504a223b6785e3752371b85797ce23fbf4eeb8))
* **webapp:** hit the proxy read cache at end of file ([#1390](https://github.com/rom-weaver/rom-weaver/issues/1390)) ([f222130](https://github.com/rom-weaver/rom-weaver/commit/f2221300474ecb4cd5e574343e783e38bed180ab))
* **webapp:** keep boot logging and the locale sort off hydration ([#1393](https://github.com/rom-weaver/rom-weaver/issues/1393)) ([ec4da9b](https://github.com/rom-weaver/rom-weaver/commit/ec4da9b58d722096c6add8c631f831c826cfdc5a))
* **webapp:** stage trimmed archive entries from OPFS paths ([#1404](https://github.com/rom-weaver/rom-weaver/issues/1404)) ([078c1eb](https://github.com/rom-weaver/rom-weaver/commit/078c1eba3407f010d39a0de2c722a53b42df2e5f))

### Reverts

* **webapp:** arm thread slots up front again ([#1400](https://github.com/rom-weaver/rom-weaver/issues/1400)) ([7fa433c](https://github.com/rom-weaver/rom-weaver/commit/7fa433c789f2de18ae64f053490d7e4b829723bc))
* **webapp:** remove the M3U playlist tool ([#1481](https://github.com/rom-weaver/rom-weaver/issues/1481)) ([0772f59](https://github.com/rom-weaver/rom-weaver/commit/0772f59b37d880a15ecc8ea3401344fdbf1aa8e5))

### Documentation

* restore patch guide content cut in v0.22.0 ([#1427](https://github.com/rom-weaver/rom-weaver/issues/1427)) ([3342ede](https://github.com/rom-weaver/rom-weaver/commit/3342ede40d42977e1a09996b2865de66d9b63698))
* retitle zero-click patching explainer and checksum intro ([#1420](https://github.com/rom-weaver/rom-weaver/issues/1420)) ([f551c2f](https://github.com/rom-weaver/rom-weaver/commit/f551c2f431c7e55803045f1e34c476f6a00f30f3))
* **webapp:** date Notices by the release that last changed it ([#1479](https://github.com/rom-weaver/rom-weaver/issues/1479)) ([293c09c](https://github.com/rom-weaver/rom-weaver/commit/293c09c369b636f069320485c96a145418f01655))

### Developer Experience

* add read-only traffic report script ([#1426](https://github.com/rom-weaver/rom-weaver/issues/1426)) ([6dc7189](https://github.com/rom-weaver/rom-weaver/commit/6dc7189c4a1e52864fa3786489cd04b341ec374c))
* measure SEO changes per page in the traffic report ([#1429](https://github.com/rom-weaver/rom-weaver/issues/1429)) ([108cd71](https://github.com/rom-weaver/rom-weaver/commit/108cd7142231af47a48d6c68d089bd48c4c90ee7))

### Dependencies

* bump fast-uri from 3.1.7 to 3.1.9 in /packages/rom-weaver-webapp ([#1385](https://github.com/rom-weaver/rom-weaver/issues/1385)) ([6749082](https://github.com/rom-weaver/rom-weaver/commit/6749082f57ff1de5aa0900da32e1ff082119bcd0))
* bump fast-uri from 3.1.8 to 3.1.9 ([#1384](https://github.com/rom-weaver/rom-weaver/issues/1384)) ([4bfc0d2](https://github.com/rom-weaver/rom-weaver/commit/4bfc0d2b97ff22e4eb653fbb3509f32a5416d23b))
* bump happy-dom from 20.14.6 to 21.0.3 in /packages/rom-weaver-webapp ([#1298](https://github.com/rom-weaver/rom-weaver/issues/1298)) ([36a1c54](https://github.com/rom-weaver/rom-weaver/commit/36a1c54bcb34821595ed831bca6882b10c03ca39))
* bump happy-dom from 21.0.3 to 21.0.4 in /packages/rom-weaver-webapp ([#1383](https://github.com/rom-weaver/rom-weaver/issues/1383)) ([a4e2536](https://github.com/rom-weaver/rom-weaver/commit/a4e2536641f414eeb6c392ec4e7f82939a2411cb))
* bump lru from 0.18.5 to 0.19.0 ([#1413](https://github.com/rom-weaver/rom-weaver/issues/1413)) ([cdfc80f](https://github.com/rom-weaver/rom-weaver/commit/cdfc80fb862ff6ac1fd5e235f2b64aa8ff37fd10))
* bump lz4_flex from 0.11.6 to 0.14.0 ([#1296](https://github.com/rom-weaver/rom-weaver/issues/1296)) ([043e43d](https://github.com/rom-weaver/rom-weaver/commit/043e43dc07fbbec5d815087785b9e88870e9014b))
* bump lzma-rust2 from 0.21.0 to 0.22.0 ([#1297](https://github.com/rom-weaver/rom-weaver/issues/1297)) ([4d2e16a](https://github.com/rom-weaver/rom-weaver/commit/4d2e16aa8ad68f38199f17c9566219b2fecb4eda))
* bump lzma-rust2 from 0.22.0 to 0.23.0 ([#1415](https://github.com/rom-weaver/rom-weaver/issues/1415)) ([f32cbb8](https://github.com/rom-weaver/rom-weaver/commit/f32cbb8cdab2e04e2933310d9fa27aa123323b02))
* bump markdown-it and markdownlint-cli2 ([#1337](https://github.com/rom-weaver/rom-weaver/issues/1337)) ([40cc175](https://github.com/rom-weaver/rom-weaver/commit/40cc17555ed34b34c9c9db4e5c7c24b9a79895b8))
* bump num-derive from 0.4.2 to 0.5.1 ([#1414](https://github.com/rom-weaver/rom-weaver/issues/1414)) ([4d7c5b6](https://github.com/rom-weaver/rom-weaver/commit/4d7c5b60921e7f4fa784f1252bf4c5ed5c312766))
* bump taiki-e/install-action from 2.87.27 to 2.87.29 in the actions group across 1 directory ([#1300](https://github.com/rom-weaver/rom-weaver/issues/1300)) ([64a7982](https://github.com/rom-weaver/rom-weaver/commit/64a7982249e3937558c54bf7828f53118c4b7cb6))
* bump taiki-e/install-action from 2.87.29 to 2.87.31 in the actions group ([#1417](https://github.com/rom-weaver/rom-weaver/issues/1417)) ([ab96821](https://github.com/rom-weaver/rom-weaver/commit/ab9682154e326dca5e7d3450bace8562b310f8c8))
* bump the build-toolchain group in /packages/rom-weaver-webapp with 4 updates ([#1292](https://github.com/rom-weaver/rom-weaver/issues/1292)) ([4161528](https://github.com/rom-weaver/rom-weaver/commit/4161528b56b6d4f68c42dd7506649ad3a07a68a2))
* bump the linting group across 1 directory with 2 updates ([#1295](https://github.com/rom-weaver/rom-weaver/issues/1295)) ([31a9e57](https://github.com/rom-weaver/rom-weaver/commit/31a9e57ca003b27cbaaa2360501b7f19a05f6c5c))
* bump the linting group in /packages/rom-weaver-webapp with 4 updates ([#1410](https://github.com/rom-weaver/rom-weaver/issues/1410)) ([407cadc](https://github.com/rom-weaver/rom-weaver/commit/407cadc2ce0068b860c75f3ba5f104184b324cfd))
* bump the other-webapp group across 1 directory with 9 updates ([#1303](https://github.com/rom-weaver/rom-weaver/issues/1303)) ([320fd83](https://github.com/rom-weaver/rom-weaver/commit/320fd83c6f1eca212931a22347c22b91fce6247c))
* bump the react group across 1 directory with 2 updates ([#1291](https://github.com/rom-weaver/rom-weaver/issues/1291)) ([14718b0](https://github.com/rom-weaver/rom-weaver/commit/14718b04362f5ed2ac587cf0c41ff7b9626a8542))
* bump the root-npm group across 1 directory with 2 updates ([#1290](https://github.com/rom-weaver/rom-weaver/issues/1290)) ([4aec682](https://github.com/rom-weaver/rom-weaver/commit/4aec682cf2c7acc920675b626a1e42b22b4e5ed0))
* bump the root-npm group with 3 updates ([#1411](https://github.com/rom-weaver/rom-weaver/issues/1411)) ([396579d](https://github.com/rom-weaver/rom-weaver/commit/396579dc022717ab42e42308ad7534a85bf7ff6e))
* bump the rust-dependencies group across 1 directory with 6 updates ([#1304](https://github.com/rom-weaver/rom-weaver/issues/1304)) ([9fbd786](https://github.com/rom-weaver/rom-weaver/commit/9fbd78690f736f6a090d76b7afdef341621817de))
* bump the rust-dependencies group with 6 updates ([#1416](https://github.com/rom-weaver/rom-weaver/issues/1416)) ([27f8b03](https://github.com/rom-weaver/rom-weaver/commit/27f8b032ec4ce3aac6fb4aed766a2d59fcda59ce))
* bump vite from 8.3.4 to 8.3.5 in /packages/rom-weaver-webapp in the build-toolchain group ([#1409](https://github.com/rom-weaver/rom-weaver/issues/1409)) ([3d76244](https://github.com/rom-weaver/rom-weaver/commit/3d7624418664bf12de1897caa9fe4aaf512c63cf))

<details>
<summary>Internal</summary>

* **cheats:** take cheat code splitting from Rust and unify title matching ([#1378](https://github.com/rom-weaver/rom-weaver/issues/1378)) ([55fdc96](https://github.com/rom-weaver/rom-weaver/commit/55fdc96c820b18005b8edb19c500caab2ac8572e))
* **checksum:** derive algorithm facts from one table and generate TS metadata ([#1374](https://github.com/rom-weaver/rom-weaver/issues/1374)) ([c20c486](https://github.com/rom-weaver/rom-weaver/commit/c20c486ad9f8165573fbcb5bb61b95f0f1b68ce6))
* **cli:** share archive selection args between probe and identify ([#1371](https://github.com/rom-weaver/rom-weaver/issues/1371)) ([575ec06](https://github.com/rom-weaver/rom-weaver/commit/575ec0610751bcda9f37b142ab27a5167f47999f))
* clone full history on every deploy channel ([#1435](https://github.com/rom-weaver/rom-weaver/issues/1435)) ([01a1840](https://github.com/rom-weaver/rom-weaver/commit/01a18407b1641be096149b6baf6a86805ce8d4a5))
* clone full history so every doc page gets lastmod ([#1430](https://github.com/rom-weaver/rom-weaver/issues/1430)) ([c638d4a](https://github.com/rom-weaver/rom-weaver/commit/c638d4a6f1c6631f5104f09759eee966c628eb30))
* **containers:** cover multi-disc pbp in cli and wasm ([#1278](https://github.com/rom-weaver/rom-weaver/issues/1278)) ([d5bba33](https://github.com/rom-weaver/rom-weaver/commit/d5bba33861bacb43244deb98d682ab954fb32742))
* **containers:** cover split, large, and multi-disc WBFS handling ([#1281](https://github.com/rom-weaver/rom-weaver/issues/1281)) ([6072dec](https://github.com/rom-weaver/rom-weaver/commit/6072dec5b2581c11de67dd7fe452551e360dc8c9))
* **containers:** dedupe CHD ECC and extract checksum plumbing ([#1368](https://github.com/rom-weaver/rom-weaver/issues/1368)) ([a98a7b5](https://github.com/rom-weaver/rom-weaver/commit/a98a7b5b485b3792474266f738670e06dcda58a4))
* **core:** share save catalog helpers and CRC primitives ([#1367](https://github.com/rom-weaver/rom-weaver/issues/1367)) ([51e7361](https://github.com/rom-weaver/rom-weaver/commit/51e73617f89267712db6d334ea0920f831829252))
* **core:** unify N64 byte order into one core type ([#1372](https://github.com/rom-weaver/rom-weaver/issues/1372)) ([abc67b1](https://github.com/rom-weaver/rom-weaver/commit/abc67b1ed2f6e459c7f74029bbbd7c0312b6544d))
* drop label runs and always deploy PR previews ([#1302](https://github.com/rom-weaver/rom-weaver/issues/1302)) ([e761163](https://github.com/rom-weaver/rom-weaver/commit/e761163984395cfb823e2a62def37c1b79d28345))
* generate hand-kept TS tables from Rust via typegen ([#1377](https://github.com/rom-weaver/rom-weaver/issues/1377)) ([4b0a834](https://github.com/rom-weaver/rom-weaver/commit/4b0a834c8afec84ab028147d658bbd2a16fd7761))
* pass original patch names to ingest ([#1360](https://github.com/rom-weaver/rom-weaver/issues/1360)) ([7a4201a](https://github.com/rom-weaver/rom-weaver/commit/7a4201a041f95f1eee08da57a9b569bc17b37837))
* **patches:** share apply/validate reports, hex, date, checked-add and varint helpers ([#1369](https://github.com/rom-weaver/rom-weaver/issues/1369)) ([915af15](https://github.com/rom-weaver/rom-weaver/commit/915af15389aabbd1340a52b13561ac3409988615))
* raise asset byte budgets by 40000 ([#1422](https://github.com/rom-weaver/rom-weaver/issues/1422)) ([92b9602](https://github.com/rom-weaver/rom-weaver/commit/92b9602e4aa4ae4a2f0acd92d152035b17bce081))
* raise the CSS raw size limit to 277000 bytes ([#1370](https://github.com/rom-weaver/rom-weaver/issues/1370)) ([d0a3b34](https://github.com/rom-weaver/rom-weaver/commit/d0a3b3452e803e61fbe0b42444173bfa51f0343a))
* read z3ds and error tables from Rust ([#1356](https://github.com/rom-weaver/rom-weaver/issues/1356)) ([48c79c9](https://github.com/rom-weaver/rom-weaver/commit/48c79c90a38ea342ae8761bc4d58ad4db9c77577))
* run webapp unit tests when shared case tables change ([#1366](https://github.com/rom-weaver/rom-weaver/issues/1366)) ([6b1e8f4](https://github.com/rom-weaver/rom-weaver/commit/6b1e8f45d478c41a3f452f7e3183cdbd9765212c))
* share cheat code split cases with Rust ([#1361](https://github.com/rom-weaver/rom-weaver/issues/1361)) ([a4db3d1](https://github.com/rom-weaver/rom-weaver/commit/a4db3d17a4935642cfa9a74960669d5f2ec24b77))
* share hard-disk and lane cases with Rust ([#1364](https://github.com/rom-weaver/rom-weaver/issues/1364)) ([aa87205](https://github.com/rom-weaver/rom-weaver/commit/aa872053c4d6f9d8fc9491c7234cefda546e4f7f))
* share one platform name normalizer ([#1362](https://github.com/rom-weaver/rom-weaver/issues/1362)) ([46f0ef5](https://github.com/rom-weaver/rom-weaver/commit/46f0ef55b3db1d11fc07902d3ff1c32d96778330))
* stop failing mutation runs on unviable mutants ([#1399](https://github.com/rom-weaver/rom-weaver/issues/1399)) ([c1715c0](https://github.com/rom-weaver/rom-weaver/commit/c1715c061ba9cafdeb7e67f73f943c2ba08de3d7))
* type command result keys from Rust ([#1381](https://github.com/rom-weaver/rom-weaver/issues/1381)) ([10d15fd](https://github.com/rom-weaver/rom-weaver/commit/10d15fd6498249accc3aa4433428e49696bbf706))
* **webapp:** drop _comment history from performance budgets ([#1301](https://github.com/rom-weaver/rom-weaver/issues/1301)) ([e01955c](https://github.com/rom-weaver/rom-weaver/commit/e01955c0d6548a75fee68bd3343a91b2f6014656))
* **webapp:** raise JS and docs-search size maximums ([#1328](https://github.com/rom-weaver/rom-weaver/issues/1328)) ([0bf3066](https://github.com/rom-weaver/rom-weaver/commit/0bf3066587eb96466fa99368f896185244c1101e))
* **webapp:** read run warnings from details only ([#1358](https://github.com/rom-weaver/rom-weaver/issues/1358)) ([4b89093](https://github.com/rom-weaver/rom-weaver/commit/4b89093fcb2b49497fefe078ec84f0682d39c005))
* **webapp:** read weave check refs and filename tokens from Rust ([#1375](https://github.com/rom-weaver/rom-weaver/issues/1375)) ([3442e77](https://github.com/rom-weaver/rom-weaver/commit/3442e7763b285b226124f240c151287ce1c38a80))
* **webapp:** stop vitest cache race in browser runner ([#1482](https://github.com/rom-weaver/rom-weaver/issues/1482)) ([9903dc4](https://github.com/rom-weaver/rom-weaver/commit/9903dc44c84ff2253cad9186dc8c752392815f56))
* **webapp:** trace swallowed Apply clicks in E2E download timeouts ([#1428](https://github.com/rom-weaver/rom-weaver/issues/1428)) ([32f9a04](https://github.com/rom-weaver/rom-weaver/commit/32f9a0487353c867b4774e0258d7b00b893c527b))
</details>
</details>

## [0.22.2](https://github.com/rom-weaver/rom-weaver/releases/tag/v0.22.2) (2026-10-18)

### Highlights

#### Improvements

* The home page's first screen now has a single Choose files button (a drop area on wider screens), a link to patch a practice ROM step by step, and a labeled diagram showing how patches are woven into a game ([#1267](https://github.com/rom-weaver/rom-weaver/issues/1267))
* Clicking or tapping anywhere on a home page workflow card now opens that workflow, and long file names on the cards wrap instead of being cut off ([#1267](https://github.com/rom-weaver/rom-weaver/issues/1267))

<details>
<summary>All changes</summary>

[Compare v0.22.1...v0.22.2](https://github.com/rom-weaver/rom-weaver/compare/v0.22.1...v0.22.2)

### User Experience

* **webapp:** redesign the home page ([#1267](https://github.com/rom-weaver/rom-weaver/issues/1267)) ([796893a](https://github.com/rom-weaver/rom-weaver/commit/796893aa717bb1d57e8d7d52172226a24aed8d7e))
</details>

## [0.22.1](https://github.com/rom-weaver/rom-weaver/releases/tag/v0.22.1) (2026-10-17)

### Highlights

#### Improvements

* Labels, error messages, and tips across the app now say what each control does or what to do next, such as "Download after patching" instead of "Post Apply Download" ([#1261](https://github.com/rom-weaver/rom-weaver/issues/1261))

#### Fixes

* Combined patches on Create Patch and Apply Patches now offer only patch formats that fit the ROM size, so a ROM of 16 MiB or more no longer fails after you pick IPS or EBP ([#1265](https://github.com/rom-weaver/rom-weaver/issues/1265))
* Starting a practice run on Apply Patches on a phone, or on Weave Patches on a small phone, now shows the whole first step, including Continue, without scrolling ([#1260](https://github.com/rom-weaver/rom-weaver/issues/1260))

<details>
<summary>All changes</summary>

[Compare v0.22.0...v0.22.1](https://github.com/rom-weaver/rom-weaver/compare/v0.22.0...v0.22.1)

### User Experience

* retitle apply, weave, identify, and 3DS pages ([#1264](https://github.com/rom-weaver/rom-weaver/issues/1264)) ([7b9783e](https://github.com/rom-weaver/rom-weaver/commit/7b9783e670723e4e9e0f9376e2f8034b32994d52))
* **webapp:** use plain wording for labels, errors, and practice runs ([#1261](https://github.com/rom-weaver/rom-weaver/issues/1261)) ([3206887](https://github.com/rom-weaver/rom-weaver/commit/3206887039fd5d8ea7120b5f2d42d41b3c7e83ed))

### Bug Fixes

* **webapp:** limit combined patch formats by size ([#1265](https://github.com/rom-weaver/rom-weaver/issues/1265)) ([fcdc395](https://github.com/rom-weaver/rom-weaver/commit/fcdc3952411a85b9f70633edf546bf3a4676114f))
* **webapp:** show the first guide card on phones ([#1260](https://github.com/rom-weaver/rom-weaver/issues/1260)) ([08e46c4](https://github.com/rom-weaver/rom-weaver/commit/08e46c455e7aea78a8b4e29348a3cdadbea3ef0b))

### Documentation

* add a guide to convert patch formats ([#1263](https://github.com/rom-weaver/rom-weaver/issues/1263)) ([e4c3707](https://github.com/rom-weaver/rom-weaver/commit/e4c37071a4e0d4db4a2787b286ca144ad5bd4bb9))
* name the source ROM checksum mismatch error ([#1262](https://github.com/rom-weaver/rom-weaver/issues/1262)) ([d51a98f](https://github.com/rom-weaver/rom-weaver/commit/d51a98f69200f0fdab89cd90d725873932e75853))

<details>
<summary>Internal</summary>

* **release:** skip search lag in release PR lookup ([#1258](https://github.com/rom-weaver/rom-weaver/issues/1258)) ([5ceae66](https://github.com/rom-weaver/rom-weaver/commit/5ceae664097c5d263ff0b48c045f550939f1779f))
</details>
</details>

## [0.22.0](https://github.com/rom-weaver/rom-weaver/releases/tag/v0.22.0) (2026-10-17)

### Highlights

#### New features

* Combine patches and ROM cheat codes into a single patch in Create, and download the combined patch from Apply and Weave ([#1213](https://github.com/rom-weaver/rom-weaver/issues/1213))
* Drop files on any page to open the workflow that fits them, such as Apply for a ROM with patches or Test for a ROM with its save (#1125, #1196)
* Checksum and Identify now handle several files at once, with a result card for each ([#1104](https://github.com/rom-weaver/rom-weaver/issues/1104))
* More of the app is translated into German and Spanish, including Settings, the cheat code tools, and Save Editor (still in beta) (#1112, #1113)

#### Improvements

* Apply and Create now download the plain ROM or patch file by default instead of a ZIP ([#1105](https://github.com/rom-weaver/rom-weaver/issues/1105))
* Apply and Create now warn when a patch changes nothing or when the Create inputs look swapped or identical (#1088, #1092, #1093)
* Complete GDI disc sets can now be compressed to CHD on the Compress page ([#1202](https://github.com/rom-weaver/rom-weaver/issues/1202))
* PSP homebrew EBOOT.PBP files can now be identified and played on the Test page ([#1238](https://github.com/rom-weaver/rom-weaver/issues/1238))

#### Fixes

* Opening rom-weaver in another tab no longer deletes files still in use in the first tab ([#1207](https://github.com/rom-weaver/rom-weaver/issues/1207))
* Files picked or dropped while the page is still loading are no longer lost ([#1234](https://github.com/rom-weaver/rom-weaver/issues/1234))
* CHD and Z3DS compression in the browser no longer hangs, and large CHD extractions no longer fail (#1200, #1241)
* Saturn discs now boot on the Test page, and Famicom Disk System games show a BIOS notice instead of crashing the tab (#1233, #1239, #1243)
* Weaves now apply in the browser when an optional patch is switched off, and check that the ROM is the one the weave expects (#1143, #1144, #1235)
* Game Genie codes containing the letter X can now be baked into the ROM ([#1236](https://github.com/rom-weaver/rom-weaver/issues/1236))
* Patching on the command line no longer overwrites the source ROM, patches, or disc tracks, and PPF undo no longer overwrites existing files (#1069, #1072, #1073)
* The command line now cleans up its temporary files, even when interrupted (#1106, #1256)

#### Security

* Weave extraction and disc track output on the command line now stay inside the output folder, and weave extraction no longer overwrites existing files (#1068, #1076)
* Emulator saves on the Test page now accept data only from the game that is running ([#1065](https://github.com/rom-weaver/rom-weaver/issues/1065))

<details>
<summary>All changes</summary>

[Compare v0.21.0...v0.22.0](https://github.com/rom-weaver/rom-weaver/compare/v0.21.0...v0.22.0)

### Features

* **patches:** add PPF undo data, SOLID info, and z3ds warning ([#1127](https://github.com/rom-weaver/rom-weaver/issues/1127)) ([1e3d774](https://github.com/rom-weaver/rom-weaver/commit/1e3d774a468b25e3105b52ce1a0f6b188e2bdbd3))
* **webapp:** checksum and identify every file added at once ([#1104](https://github.com/rom-weaver/rom-weaver/issues/1104)) ([fb1f8cf](https://github.com/rom-weaver/rom-weaver/commit/fb1f8cfa0c2a17d86b7bbeb3b1fa07f7da14c973))
* **webapp:** combine patches and cheats ([#1213](https://github.com/rom-weaver/rom-weaver/issues/1213)) ([06ecd9a](https://github.com/rom-weaver/rom-weaver/commit/06ecd9a75b3a49dc802b24b05007b1e06b07e7fb))
* **webapp:** download the bare file from Apply and Create by default ([#1105](https://github.com/rom-weaver/rom-weaver/issues/1105)) ([f273537](https://github.com/rom-weaver/rom-weaver/commit/f2735376aac367672bd9feedc810f9d5900600ad))
* **webapp:** route dropped files to the workflow that fits ([#1125](https://github.com/rom-weaver/rom-weaver/issues/1125)) ([e5b4564](https://github.com/rom-weaver/rom-weaver/commit/e5b45643e95613a8f9b6a6626e3c68e359140066))
* **webapp:** show a calm no-match notice for unknown ROMs in Identify ([#1101](https://github.com/rom-weaver/rom-weaver/issues/1101)) ([5a6b1be](https://github.com/rom-weaver/rom-weaver/commit/5a6b1bed45654bad51a75ba9a13e18f0c28d2bb6))
* **webapp:** translate cheat database, Save Editor, and emulator saves ([#1113](https://github.com/rom-weaver/rom-weaver/issues/1113)) ([bc55be9](https://github.com/rom-weaver/rom-weaver/commit/bc55be90e95f9a66a7cabedcdf82ba5067ff477b))
* **webapp:** translate settings groups, option labels, and the 404 page ([#1112](https://github.com/rom-weaver/rom-weaver/issues/1112)) ([b919f5a](https://github.com/rom-weaver/rom-weaver/commit/b919f5aaa53920b34b04755b97fb840a1a683201))

### User Experience

* **docs:** add guide tool shortcuts ([#1197](https://github.com/rom-weaver/rom-weaver/issues/1197)) ([a1535ca](https://github.com/rom-weaver/rom-weaver/commit/a1535cab3800ef1c634ef80abcfb79bc8c1bd4a9))
* **webapp:** accept a Create mode query ([#1221](https://github.com/rom-weaver/rom-weaver/issues/1221)) ([442b40c](https://github.com/rom-weaver/rom-weaver/commit/442b40c49ac3ed8940cf1a7a982084511744ee2d))
* **webapp:** add cheat code entry pages ([#1214](https://github.com/rom-weaver/rom-weaver/issues/1214)) ([00173a2](https://github.com/rom-weaver/rom-weaver/commit/00173a202d053b9998dde6153dc75de13c9ed157))
* **webapp:** clarify patch check labels ([#1194](https://github.com/rom-weaver/rom-weaver/issues/1194)) ([5d3241b](https://github.com/rom-weaver/rom-weaver/commit/5d3241bd034bb010786a3e0d535088ae700c8d50))
* **webapp:** match guide footer tool labels to their shortcuts ([#1219](https://github.com/rom-weaver/rom-weaver/issues/1219)) ([a326e61](https://github.com/rom-weaver/rom-weaver/commit/a326e61f687092f6463888bafe8e27d8b863d9ea))
* **webapp:** move Create to /create-rom-patch ([#1220](https://github.com/rom-weaver/rom-weaver/issues/1220)) ([1617946](https://github.com/rom-weaver/rom-weaver/commit/16179468d7358de44c492a8dbd2c36d182307e72))
* **webapp:** route drops from any page ([#1196](https://github.com/rom-weaver/rom-weaver/issues/1196)) ([b5704d4](https://github.com/rom-weaver/rom-weaver/commit/b5704d4d2db6561e1028c7a2caaeadb99ad3b1be))
* **workflows:** clarify recipient paths and recovery guidance ([#1067](https://github.com/rom-weaver/rom-weaver/issues/1067)) ([8bfd185](https://github.com/rom-weaver/rom-weaver/commit/8bfd185dcd88562d39e583c99e0b0f5ef6ad9dce))

### Bug Fixes

* **chd:** honor compression profile levels ([#1203](https://github.com/rom-weaver/rom-weaver/issues/1203)) ([f4752e1](https://github.com/rom-weaver/rom-weaver/commit/f4752e1e4883d10eb6e001788495b88869d9fc0e))
* **chd:** preallocate extracted disc images ([#1200](https://github.com/rom-weaver/rom-weaver/issues/1200)) ([be6a402](https://github.com/rom-weaver/rom-weaver/commit/be6a4023d93c3e1e6bc49810c84094c73480e48b))
* **chd:** reserve heap before compress threads ([#1241](https://github.com/rom-weaver/rom-weaver/issues/1241)) ([8bfc5f0](https://github.com/rom-weaver/rom-weaver/commit/8bfc5f0962c3f4fef718de0c677d425f230876f9))
* **cheats:** treat X as Game Genie data on NES ([#1236](https://github.com/rom-weaver/rom-weaver/issues/1236)) ([22626c3](https://github.com/rom-weaver/rom-weaver/commit/22626c3f33f6bb21badd2a26627eada2d05c2c29))
* **cli:** accept a help flag after the help subcommand ([#1169](https://github.com/rom-weaver/rom-weaver/issues/1169)) ([e48a6a3](https://github.com/rom-weaver/rom-weaver/commit/e48a6a3b5619d8a052fe9c5d01fac075b9f440e1))
* **cli:** accept command aliases in man ([#1168](https://github.com/rom-weaver/rom-weaver/issues/1168)) ([b442070](https://github.com/rom-weaver/rom-weaver/commit/b4420706271843d3e2f3715cef964900b3b8e0cf))
* **cli:** accept the min level for CHD zlib codecs ([#1154](https://github.com/rom-weaver/rom-weaver/issues/1154)) ([e0a7753](https://github.com/rom-weaver/rom-weaver/commit/e0a7753706904f6683d70ae0b931fac0a1519b49))
* **cli:** check weave rom.checks against raw ROM ([#1246](https://github.com/rom-weaver/rom-weaver/issues/1246)) ([12d55df](https://github.com/rom-weaver/rom-weaver/commit/12d55dfa82eaa6ffbffc2d73b9e6e6d12709bd85))
* **cli:** clarify compress/extract/trim/probe/formats messages and conflicts ([#1084](https://github.com/rom-weaver/rom-weaver/issues/1084)) ([9145879](https://github.com/rom-weaver/rom-weaver/commit/914587938214faf1c2ad3d1f01c3e8cd8047be58))
* **cli:** clean probe, usage, and trim messages ([#1124](https://github.com/rom-weaver/rom-weaver/issues/1124)) ([f4b33a4](https://github.com/rom-weaver/rom-weaver/commit/f4b33a4be89397b03bb80396e7428d072017d8c6))
* **cli:** correct identify, checksum, and cheat diagnostics ([#1086](https://github.com/rom-weaver/rom-weaver/issues/1086)) ([6f7c5b4](https://github.com/rom-weaver/rom-weaver/commit/6f7c5b449aaf3732f793786f6ec202ef5a772c2e))
* **cli:** describe split-bin track file names ([#1121](https://github.com/rom-weaver/rom-weaver/issues/1121)) ([31501bf](https://github.com/rom-weaver/rom-weaver/commit/31501bf93c7c3d8009fff96319c938fc61abac7b))
* **cli:** enforce --patch-input-check and --patch-output-check ([#1159](https://github.com/rom-weaver/rom-weaver/issues/1159)) ([4ea43e6](https://github.com/rom-weaver/rom-weaver/commit/4ea43e6a80bc59ce30c56d8a6045e1b398c134e8))
* **cli:** exit 1 when independent validate finds a failure ([#1128](https://github.com/rom-weaver/rom-weaver/issues/1128)) ([ae618ce](https://github.com/rom-weaver/rom-weaver/commit/ae618cef2ae5eb5a0959a17164d438ac2196e607))
* **cli:** explain that patch validate does not read stdin ([#1182](https://github.com/rom-weaver/rom-weaver/issues/1182)) ([21179a2](https://github.com/rom-weaver/rom-weaver/commit/21179a2f7bd3b3843239bee17fc63361dd51ffa4))
* **cli:** fail man --install when no man directory can be resolved ([#1180](https://github.com/rom-weaver/rom-weaver/issues/1180)) ([87cce55](https://github.com/rom-weaver/rom-weaver/commit/87cce5555cf0789f4a77c5145b59a74d7ce7bfa9))
* **cli:** fail on damaged archives instead of hashing their bytes ([#1160](https://github.com/rom-weaver/rom-weaver/issues/1160)) ([702441b](https://github.com/rom-weaver/rom-weaver/commit/702441b9ab11304e0cc351caa72cc14db996449f))
* **cli:** give each run a private temp folder removed on exit ([#1106](https://github.com/rom-weaver/rom-weaver/issues/1106)) ([9d37786](https://github.com/rom-weaver/rom-weaver/commit/9d377868a175b9da6568802b0c3bcb1b747d404e))
* **cli:** hash base for first base checks ([#1245](https://github.com/rom-weaver/rom-weaver/issues/1245)) ([097145a](https://github.com/rom-weaver/rom-weaver/commit/097145adde9ca6c800d67f8a94cd6fd7c2b31f6b))
* **cli:** headerless .sfc output and per-patch validate verdicts ([#1120](https://github.com/rom-weaver/rom-weaver/issues/1120)) ([f5e4054](https://github.com/rom-weaver/rom-weaver/commit/f5e4054370630e0f90822cf0e2fa402243fe2b3c))
* **cli:** list MOD in patch create plans only for Paper Mario ([#1171](https://github.com/rom-weaver/rom-weaver/issues/1171)) ([663ea18](https://github.com/rom-weaver/rom-weaver/commit/663ea188ed87c060f5c7ce781c0058d0fb7d0254))
* **cli:** make patch validate honor original-ROM patches and drop rejected apply outputs ([#1085](https://github.com/rom-weaver/rom-weaver/issues/1085)) ([eb4464e](https://github.com/rom-weaver/rom-weaver/commit/eb4464e2692bf6cdf9c781ff617719640f055e9d))
* **cli:** match identify --hash md5 and sha1 lookups with --size ([#1165](https://github.com/rom-weaver/rom-weaver/issues/1165)) ([6b05b44](https://github.com/rom-weaver/rom-weaver/commit/6b05b44a028c7daa5bf0f9e21ad097dede70a64f))
* **cli:** name the real cause in six misleading errors ([#1167](https://github.com/rom-weaver/rom-weaver/issues/1167)) ([894eba2](https://github.com/rom-weaver/rom-weaver/commit/894eba2b06a4564969e02b818d6940a660688582))
* **cli:** name the selected member when probe -s cannot read it ([#1156](https://github.com/rom-weaver/rom-weaver/issues/1156)) ([4125020](https://github.com/rom-weaver/rom-weaver/commit/4125020fb107eb08a1bc44de0e1272f74d60ff52))
* **cli:** patch every CHD track that aliases the target ([#1081](https://github.com/rom-weaver/rom-weaver/issues/1081)) ([ee8788b](https://github.com/rom-weaver/rom-weaver/commit/ee8788b990530fba4c86c7bf9cf7838d366888a6))
* **cli:** polish error wording, help text, and man page versions ([#1099](https://github.com/rom-weaver/rom-weaver/issues/1099)) ([68594dd](https://github.com/rom-weaver/rom-weaver/commit/68594ddfb8ef8c420dc4b05acaaccd59b6d2bef6))
* **cli:** preserve disc patch sources and companion outputs ([#1072](https://github.com/rom-weaver/rom-weaver/issues/1072)) ([07bbd93](https://github.com/rom-weaver/rom-weaver/commit/07bbd9303ed730ed21f63006594f97bc13a9cfbc))
* **cli:** preserve existing PPF undo outputs ([#1069](https://github.com/rom-weaver/rom-weaver/issues/1069)) ([56f1865](https://github.com/rom-weaver/rom-weaver/commit/56f1865adbdcd575a8d604d05624f38c4177bce8))
* **cli:** preserve patch sources when publishing compressed output ([#1073](https://github.com/rom-weaver/rom-weaver/issues/1073)) ([67a3387](https://github.com/rom-weaver/rom-weaver/commit/67a3387598458403f915a66a0b4f590ba77e3792))
* **cli:** quiet trim success and report missing cheat databases at run time ([#1100](https://github.com/rom-weaver/rom-weaver/issues/1100)) ([8eeafe8](https://github.com/rom-weaver/rom-weaver/commit/8eeafe87e75c7cd59ddb8ef1eb3f9fd9ddb88e09))
* **cli:** reject an unknown --system in identify --hash ([#1164](https://github.com/rom-weaver/rom-weaver/issues/1164)) ([051b0d5](https://github.com/rom-weaver/rom-weaver/commit/051b0d52735e96d63749d98a9e99740ff04131af))
* **cli:** reject empty zip and 7z archives on extract ([#1155](https://github.com/rom-weaver/rom-weaver/issues/1155)) ([f68042d](https://github.com/rom-weaver/rom-weaver/commit/f68042d3c72962eb011dc36426eb6dbf595eb558))
* **cli:** reject piped ROM input to patch apply and validate ([#1175](https://github.com/rom-weaver/rom-weaver/issues/1175)) ([f857515](https://github.com/rom-weaver/rom-weaver/commit/f8575159cc7b763f967c6e762dc547f2cca8ecf0))
* **cli:** reject pipes as patch create inputs ([#1161](https://github.com/rom-weaver/rom-weaver/issues/1161)) ([5750254](https://github.com/rom-weaver/rom-weaver/commit/575025435e69a2e7ffe40cbd224dbd54e6503c3b))
* **cli:** reject weave patch selectors that match nothing and clean up weave parse output ([#1087](https://github.com/rom-weaver/rom-weaver/issues/1087)) ([353d479](https://github.com/rom-weaver/rom-weaver/commit/353d479d34a5730575a5b62c1e2c608a3c026d1f))
* **cli:** remove empty output dir after failed extract ([#1119](https://github.com/rom-weaver/rom-weaver/issues/1119)) ([2f0a95e](https://github.com/rom-weaver/rom-weaver/commit/2f0a95ecc097b5c8e6c9fc9207e637a8c67c2857))
* **cli:** report complete plans for read-only and save dry runs ([#1166](https://github.com/rom-weaver/rom-weaver/issues/1166)) ([b38e388](https://github.com/rom-weaver/rom-weaver/commit/b38e388791b0b457498e9c07f0c336cfd4f6cb5f))
* **cli:** show patch handler warnings in the terminal ([#1088](https://github.com/rom-weaver/rom-weaver/issues/1088)) ([f7fc7cf](https://github.com/rom-weaver/rom-weaver/commit/f7fc7cfec1dcf7daef0c5665c2eb6b1579d16b14))
* **cli:** stop decoding raw files that only look like gzip or bzip2 ([#1174](https://github.com/rom-weaver/rom-weaver/issues/1174)) ([fe31759](https://github.com/rom-weaver/rom-weaver/commit/fe317595fe963481c3cc726098ba56bb81e58711))
* **cli:** use canonical patch check flags in weave create ([#1102](https://github.com/rom-weaver/rom-weaver/issues/1102)) ([7f10c00](https://github.com/rom-weaver/rom-weaver/commit/7f10c00019f96a549e0ad10c7a841426d88a171d))
* **cli:** warn when auto N64 byte order keeps a guessed order ([#1172](https://github.com/rom-weaver/rom-weaver/issues/1172)) ([2cb7734](https://github.com/rom-weaver/rom-weaver/commit/2cb7734863d5e2c33b0c1a7187fb6ef23a1ff14a))
* **cli:** write the implicit .bin apply output as a raw ROM ([#1177](https://github.com/rom-weaver/rom-weaver/issues/1177)) ([7319bb0](https://github.com/rom-weaver/rom-weaver/commit/7319bb046a941e7aae4ccc642739563bd49710cc))
* **containers:** accept pbp with empty psar ([#1238](https://github.com/rom-weaver/rom-weaver/issues/1238)) ([623e09c](https://github.com/rom-weaver/rom-weaver/commit/623e09ce6d4655450c7de424698b21f3bd360e45))
* **containers:** write z3ds underlying magic ([#1237](https://github.com/rom-weaver/rom-weaver/issues/1237)) ([9835dee](https://github.com/rom-weaver/rom-weaver/commit/9835dee713a9ae8355fd983816c3f230dec719cf))
* **core:** retry interrupted reads and file copies ([#1126](https://github.com/rom-weaver/rom-weaver/issues/1126)) ([9ae1553](https://github.com/rom-weaver/rom-weaver/commit/9ae1553eca88e86132ec2cebba57c46cebc48e48))
* **cso:** reject malformed compressed blocks ([#1206](https://github.com/rom-weaver/rom-weaver/issues/1206)) ([a5bcbd5](https://github.com/rom-weaver/rom-weaver/commit/a5bcbd5d3593d54ba338f2947b57ed9cc9af6eb8))
* **nfs:** preserve browser companion files ([#1201](https://github.com/rom-weaver/rom-weaver/issues/1201)) ([f674d70](https://github.com/rom-weaver/rom-weaver/commit/f674d70ef6f9c160fe1f87279eef2f8ce5e6ee6e))
* **patches:** name the file when a BPS or xdelta patch is truncated ([#1157](https://github.com/rom-weaver/rom-weaver/issues/1157)) ([b7cbce0](https://github.com/rom-weaver/rom-weaver/commit/b7cbce0a130cac163c8c0d957f246cb3253197f8))
* **patches:** report corrupt SOLID patches and drop partial output ([#1176](https://github.com/rom-weaver/rom-weaver/issues/1176)) ([a3287dd](https://github.com/rom-weaver/rom-weaver/commit/a3287dd4a83548edc99c471377d63851abb59714))
* **patches:** warn on window-less VCDIFF patches in apply and validate ([#1178](https://github.com/rom-weaver/rom-weaver/issues/1178)) ([818eb09](https://github.com/rom-weaver/rom-weaver/commit/818eb0988ac9ee6f8ddb01b4137fc72aea6dbdb5))
* **patches:** warn when MOD create source differs ([#1118](https://github.com/rom-weaver/rom-weaver/issues/1118)) ([1669064](https://github.com/rom-weaver/rom-weaver/commit/166906471e6b66a11fec349586503eb62c67cc52))
* reject corrupt gzip and recover browser workflows ([#1083](https://github.com/rom-weaver/rom-weaver/issues/1083)) ([2df6689](https://github.com/rom-weaver/rom-weaver/commit/2df6689d621bafcd497d1af83e89555029203a61))
* remove leaked temp dirs on interrupt and in tests ([#1256](https://github.com/rom-weaver/rom-weaver/issues/1256)) ([e789b99](https://github.com/rom-weaver/rom-weaver/commit/e789b992876b02dc01acf07faf63a0f775796c4d))
* **wasm:** propagate browser storage failures ([#1199](https://github.com/rom-weaver/rom-weaver/issues/1199)) ([a7d5ffa](https://github.com/rom-weaver/rom-weaver/commit/a7d5ffa62f542b5cfb5a5da1a35fd6f4b402383f))
* **webapp:** align expected rom cards with the selected view ([#1195](https://github.com/rom-weaver/rom-weaver/issues/1195)) ([63a34e9](https://github.com/rom-weaver/rom-weaver/commit/63a34e968242e43c7276db90c28c16a039aff44f))
* **webapp:** align trim, extract, and PPF undo inputs with their real behavior ([#1091](https://github.com/rom-weaver/rom-weaver/issues/1091)) ([858a5d5](https://github.com/rom-weaver/rom-weaver/commit/858a5d5c6dbbd0903711919d00a4c7aeb097cf39))
* **webapp:** apply dialog accent immediately ([#1240](https://github.com/rom-weaver/rom-weaver/issues/1240)) ([2067238](https://github.com/rom-weaver/rom-weaver/commit/206723852eb026184e1129e803d23514ccbc3e3a))
* **webapp:** apply imported weaves with an optional patch switched off ([#1144](https://github.com/rom-weaver/rom-weaver/issues/1144)) ([75d4482](https://github.com/rom-weaver/rom-weaver/commit/75d4482efd51e3091db4b2ac0c370a7750a9e6fd))
* **webapp:** block FDS games without a BIOS ([#1233](https://github.com/rom-weaver/rom-weaver/issues/1233)) ([f966868](https://github.com/rom-weaver/rom-weaver/commit/f966868edc5a6241fdaca18b263166e1c337e861))
* **webapp:** boot Saturn discs in the emulator ([#1243](https://github.com/rom-weaver/rom-weaver/issues/1243)) ([ee7d5a1](https://github.com/rom-weaver/rom-weaver/commit/ee7d5a1dca557c6a4f8dbf7ccca66861c0798b14))
* **webapp:** bound data-saver identification downloads ([#1071](https://github.com/rom-weaver/rom-weaver/issues/1071)) ([f525845](https://github.com/rom-weaver/rom-weaver/commit/f5258450ff8cc0b0f4c4d9357b5900d6519c855f))
* **webapp:** call the tool Save Editor everywhere ([#1109](https://github.com/rom-weaver/rom-weaver/issues/1109)) ([8acc9b9](https://github.com/rom-weaver/rom-weaver/commit/8acc9b9436726bbf550258b61099bde4f98bec1c))
* **webapp:** clear trim checksum progress after an empty file ([#1146](https://github.com/rom-weaver/rom-weaver/issues/1146)) ([e793cef](https://github.com/rom-weaver/rom-weaver/commit/e793cef8389b0bcb3ce25802f087b2faf6820dc4))
* **webapp:** compress GDI disc groups ([#1202](https://github.com/rom-weaver/rom-weaver/issues/1202)) ([721f20d](https://github.com/rom-weaver/rom-weaver/commit/721f20daade90494148f892425130e3dbb93e383))
* **webapp:** count the games that share a save layout ([#1152](https://github.com/rom-weaver/rom-weaver/issues/1152)) ([2732e5f](https://github.com/rom-weaver/rom-weaver/commit/2732e5f5d93221a77d712f072cea0e389ea79f35))
* **webapp:** disable Trim for unsupported inputs before confirming ([#1147](https://github.com/rom-weaver/rom-weaver/issues/1147)) ([07c6ff0](https://github.com/rom-weaver/rom-weaver/commit/07c6ff00b4640c65904c147370ec2021fe47f414))
* **webapp:** enforce weave expected-ROM checks ([#1235](https://github.com/rom-weaver/rom-weaver/issues/1235)) ([75e175a](https://github.com/rom-weaver/rom-weaver/commit/75e175aaa98e395cb2a8d25e46dd6dffa6b15d53))
* **webapp:** expose one home link and a localized update label ([#1111](https://github.com/rom-weaver/rom-weaver/issues/1111)) ([f36a6af](https://github.com/rom-weaver/rom-weaver/commit/f36a6af274de937d71849c06b906aea206cf2464))
* **webapp:** fail unreadable patches on their card ([#1117](https://github.com/rom-weaver/rom-weaver/issues/1117)) ([e9291bf](https://github.com/rom-weaver/rom-weaver/commit/e9291bfc1e80be25341515ab8f16ac55374557f6))
* **webapp:** fit translated related links ([#1116](https://github.com/rom-weaver/rom-weaver/issues/1116)) ([56cf39e](https://github.com/rom-weaver/rom-weaver/commit/56cf39e669070a20391d810ff375d1aeab21de43))
* **webapp:** flag failed patch checks and identical Create inputs ([#1093](https://github.com/rom-weaver/rom-weaver/issues/1093)) ([f87ff9a](https://github.com/rom-weaver/rom-weaver/commit/f87ff9a8b84835069f6c23ae9efbb4aedde136c9))
* **webapp:** guide archive and memory error recovery ([#1074](https://github.com/rom-weaver/rom-weaver/issues/1074)) ([e75e52f](https://github.com/rom-weaver/rom-weaver/commit/e75e52f2ba9ff36b87323613ad10fcca3eca37ad))
* **webapp:** hide edit link for untracked docs ([#1231](https://github.com/rom-weaver/rom-weaver/issues/1231)) ([edcca56](https://github.com/rom-weaver/rom-weaver/commit/edcca56d02831779a30ad6aeb6697859fe588823))
* **webapp:** keep apply anyway when the output format changes ([#1141](https://github.com/rom-weaver/rom-weaver/issues/1141)) ([becb756](https://github.com/rom-weaver/rom-weaver/commit/becb7567b16fb9fcd6a00bc20656f5f50a556f60))
* **webapp:** keep disc extension for the emulator ([#1239](https://github.com/rom-weaver/rom-weaver/issues/1239)) ([ab4f830](https://github.com/rom-weaver/rom-weaver/commit/ab4f830fb325e7b6344bf9687695fe7f956b0036))
* **webapp:** keep files picked before hydration ([#1234](https://github.com/rom-weaver/rom-weaver/issues/1234)) ([e73fbd9](https://github.com/rom-weaver/rom-weaver/commit/e73fbd91001e73413bc8738f364cb812eacbe402))
* **webapp:** keep settings discard confirmation interactive ([#1066](https://github.com/rom-weaver/rom-weaver/issues/1066)) ([68223ca](https://github.com/rom-weaver/rom-weaver/commit/68223ca29f53377bae1665fb00fdddce6ff9995a))
* **webapp:** keep the weave format when including the ROM ([#1142](https://github.com/rom-weaver/rom-weaver/issues/1142)) ([e3aed01](https://github.com/rom-weaver/rom-weaver/commit/e3aed011f8a478196ac093b918f4c9ae419538d2))
* **webapp:** land focus on main after Find and docs pager, align original ROM wording ([#1098](https://github.com/rom-weaver/rom-weaver/issues/1098)) ([250e64a](https://github.com/rom-weaver/rom-weaver/commit/250e64a9e21c462efb7355cd1056cad36888b46d))
* **webapp:** list each game once when creating a save ([#1110](https://github.com/rom-weaver/rom-weaver/issues/1110)) ([1a1d362](https://github.com/rom-weaver/rom-weaver/commit/1a1d362f0902ae86898c35e6074e739783d2410e))
* **webapp:** match hydration to the offline copy setting ([#1149](https://github.com/rom-weaver/rom-weaver/issues/1149)) ([843619a](https://github.com/rom-weaver/rom-weaver/commit/843619afeec71b1548fa045eac7ef80f6e4163e0))
* **webapp:** move workflow alternate Links into middleware ([#1218](https://github.com/rom-weaver/rom-weaver/issues/1218)) ([982fa92](https://github.com/rom-weaver/rom-weaver/commit/982fa9248f1c45890ab14afefb637a9249297f6f))
* **webapp:** name the convert and compress tool Compress ([#1108](https://github.com/rom-weaver/rom-weaver/issues/1108)) ([16fb884](https://github.com/rom-weaver/rom-weaver/commit/16fb88430df6dc93db66c8c317bce370a8604b57))
* **webapp:** point discovery files at their own origin ([#1232](https://github.com/rom-weaver/rom-weaver/issues/1232)) ([d1c2c29](https://github.com/rom-weaver/rom-weaver/commit/d1c2c296be298500ab0be73813b8e02db8d80ecb))
* **webapp:** preserve outputs across tabs ([#1207](https://github.com/rom-weaver/rom-weaver/issues/1207)) ([78a0ba4](https://github.com/rom-weaver/rom-weaver/commit/78a0ba4f9ef6b7c2fdafbbfc6e4f659dc35b716d))
* **webapp:** remove ineffective dynamic imports ([#1198](https://github.com/rom-weaver/rom-weaver/issues/1198)) ([97b877d](https://github.com/rom-weaver/rom-weaver/commit/97b877dd5e4ad878098ba67d4fe1c3784d2750e3))
* **webapp:** repair 404 Docs link, flushSync warning, and save editor plurals ([#1095](https://github.com/rom-weaver/rom-weaver/issues/1095)) ([4c59688](https://github.com/rom-weaver/rom-weaver/commit/4c596884071981589665255f3da73282c17891d8))
* **webapp:** reset theme and accent when restoring defaults ([#1151](https://github.com/rom-weaver/rom-weaver/issues/1151)) ([18ef5d2](https://github.com/rom-weaver/rom-weaver/commit/18ef5d28aeadd27239a9e496185206f95485a705))
* **webapp:** restore saved accent labels ([#1205](https://github.com/rom-weaver/rom-weaver/issues/1205)) ([c5847e4](https://github.com/rom-weaver/rom-weaver/commit/c5847e4d7b622653f3dbcb5dece5468fe501f198))
* **webapp:** retain identified ROMs in Apply ([#1204](https://github.com/rom-weaver/rom-weaver/issues/1204)) ([37bd7fc](https://github.com/rom-weaver/rom-weaver/commit/37bd7fc897427f0afba1fc804db18fb9d56507c9))
* **webapp:** set the page language to the chosen locale ([#1150](https://github.com/rom-weaver/rom-weaver/issues/1150)) ([87050b7](https://github.com/rom-weaver/rom-weaver/commit/87050b7ca28948920d4ecfce4b2461765b735e91))
* **webapp:** settle archive selections when forms unmount ([#1070](https://github.com/rom-weaver/rom-weaver/issues/1070)) ([7647fd1](https://github.com/rom-weaver/rom-weaver/commit/7647fd18a4a6355493ed56d0fb1d931c5c11c766))
* **webapp:** show Applied instead of Verified when no checksum was compared ([#1103](https://github.com/rom-weaver/rom-weaver/issues/1103)) ([4994bc2](https://github.com/rom-weaver/rom-weaver/commit/4994bc26bbcd78fd0e238ba27c634a08481aaeea))
* **webapp:** show patch handler warnings after Apply and Create ([#1092](https://github.com/rom-weaver/rom-weaver/issues/1092)) ([9f720ca](https://github.com/rom-weaver/rom-weaver/commit/9f720cab318470561b86568bd07e19f4613ca498))
* **webapp:** skip weave checks after a switched-off optional patch ([#1143](https://github.com/rom-weaver/rom-weaver/issues/1143)) ([df0c876](https://github.com/rom-weaver/rom-weaver/commit/df0c8768d9f749f68f81b00b9b6ce52485f9595a))
* **webapp:** stop logging expected OPFS misses as errors ([#1145](https://github.com/rom-weaver/rom-weaver/issues/1145)) ([28170fc](https://github.com/rom-weaver/rom-weaver/commit/28170fc14f807f8e67668939ca32155be842957e))
* **webapp:** tidy Save Editor heading, settings Level label and theme hint ([#1090](https://github.com/rom-weaver/rom-weaver/issues/1090)) ([519b75b](https://github.com/rom-weaver/rom-weaver/commit/519b75b01b413cf201a77ef582b332c9031f2b43))
* **webapp:** title beta pages and skip locked OPFS cleanup ([#1123](https://github.com/rom-weaver/rom-weaver/issues/1123)) ([41b9898](https://github.com/rom-weaver/rom-weaver/commit/41b98988c4a9d15bfe4f898d8b93b65377d69aa5))
* **webapp:** unload the old game and tolerate a denied wake lock ([#1148](https://github.com/rom-weaver/rom-weaver/issues/1148)) ([398c838](https://github.com/rom-weaver/rom-weaver/commit/398c838497a4aa3729b0a4b8fdca164de886819c))
* **webapp:** use the X | rom-weaver page title everywhere ([#1107](https://github.com/rom-weaver/rom-weaver/issues/1107)) ([6ce140a](https://github.com/rom-weaver/rom-weaver/commit/6ce140afa478ce5510c714c4a138d81663ac354a))

### Security

* address repository scan findings ([#1192](https://github.com/rom-weaver/rom-weaver/issues/1192)) ([297a683](https://github.com/rom-weaver/rom-weaver/commit/297a6839a9385a697be001b5ddff3d3d3d2fa762))
* **cli:** contain staged disc track outputs ([#1076](https://github.com/rom-weaver/rom-weaver/issues/1076)) ([3812c9c](https://github.com/rom-weaver/rom-weaver/commit/3812c9cd67eec733a84bbe121083a8db6269a569))
* **cli:** prevent weave extraction from overwriting files ([#1068](https://github.com/rom-weaver/rom-weaver/issues/1068)) ([5799a88](https://github.com/rom-weaver/rom-weaver/commit/5799a889c43f80f677d51cdd4141368123010bcb))
* **core:** bound codec allocation before validating decoded data ([#1075](https://github.com/rom-weaver/rom-weaver/issues/1075)) ([b3a15f5](https://github.com/rom-weaver/rom-weaver/commit/b3a15f5f8111265b633f2b2eb793df1c618f4680))
* **webapp:** bind emulator saves to the active player ([#1065](https://github.com/rom-weaver/rom-weaver/issues/1065)) ([72be8da](https://github.com/rom-weaver/rom-weaver/commit/72be8da3a2d6f25cd74e2a8e2d1729186cf54373))

### Accessibility

* **webapp:** match control names to visible text for axe 4.14 ([#1122](https://github.com/rom-weaver/rom-weaver/issues/1122)) ([b963389](https://github.com/rom-weaver/rom-weaver/commit/b963389b27af42fa585a5753ab4a693f86081221))

### Performance Improvements

* **webapp:** coalesce runtime import shims ([#1211](https://github.com/rom-weaver/rom-weaver/issues/1211)) ([4a48f2b](https://github.com/rom-weaver/rom-weaver/commit/4a48f2bfdd8e04fced65cdb404111ef64086d23c))

### Documentation

* add author apply links and strengthen conversion guides ([#1064](https://github.com/rom-weaver/rom-weaver/issues/1064)) ([0f0c560](https://github.com/rom-weaver/rom-weaver/commit/0f0c560c7fbeac037c21bd8c694af3efbe4c87ec))
* **agents:** restart the preview server after a rebuild ([#1138](https://github.com/rom-weaver/rom-weaver/issues/1138)) ([7f42bbd](https://github.com/rom-weaver/rom-weaver/commit/7f42bbd812037d7976b99810eac40234df008eb8))
* align browser guides and first-patch tutorial with the UI ([#1094](https://github.com/rom-weaver/rom-weaver/issues/1094)) ([7d334b0](https://github.com/rom-weaver/rom-weaver/commit/7d334b03793ea52f1d5863dbd2aa80c63ead7dc8))
* clarify patch guide search intent and BPS steps ([#1077](https://github.com/rom-weaver/rom-weaver/issues/1077)) ([52f8ed3](https://github.com/rom-weaver/rom-weaver/commit/52f8ed313c4ec51f9030d89bee72409ea1b168f9))
* clarify patch-author recipient links ([#1079](https://github.com/rom-weaver/rom-weaver/issues/1079)) ([dabb3e0](https://github.com/rom-weaver/rom-weaver/commit/dabb3e07ce4f13639f9a4426a97a534d919ae2d8))
* **cli:** explain why an explicit .bin apply output is ambiguous ([#1163](https://github.com/rom-weaver/rom-weaver/issues/1163)) ([3082d80](https://github.com/rom-weaver/rom-weaver/commit/3082d80fcff704a98fba2ded6fc3d0a2a6412b5f))
* **cli:** state that --patch-optional needs a value ([#1162](https://github.com/rom-weaver/rom-weaver/issues/1162)) ([e22d39e](https://github.com/rom-weaver/rom-weaver/commit/e22d39ecf6256022b8e7365e34ca320d8327613c))
* **cli:** state that patch validate --plan exits 0 on failed verdicts ([#1179](https://github.com/rom-weaver/rom-weaver/issues/1179)) ([830f6b8](https://github.com/rom-weaver/rom-weaver/commit/830f6b8339d5644036d852f7e93e96193f813160))
* **cli:** state which commands read stdin during a dry run ([#1170](https://github.com/rom-weaver/rom-weaver/issues/1170)) ([02fc6ab](https://github.com/rom-weaver/rom-weaver/commit/02fc6ab8a0de38e68234f72704bbeb9c32df8c44))
* **cli:** use identify --system aliases the builtin catalog knows ([#1173](https://github.com/rom-weaver/rom-weaver/issues/1173)) ([4f1d8e4](https://github.com/rom-weaver/rom-weaver/commit/4f1d8e4bdd6bac077a4c029fd15df465ab909a75))
* correct stale CLI docs and break up dense guides ([#1082](https://github.com/rom-weaver/rom-weaver/issues/1082)) ([fb98ca3](https://github.com/rom-weaver/rom-weaver/commit/fb98ca3e330103457aa980a6f0944a8cfefce2e7))
* fix MCP hosting pointer, Scoop man path, and missing CLI flags ([#1097](https://github.com/rom-weaver/rom-weaver/issues/1097)) ([4ffe484](https://github.com/rom-weaver/rom-weaver/commit/4ffe48476a468281387edc54b39e536771ea373e))
* mark CLI-only patch Create formats ([#1254](https://github.com/rom-weaver/rom-weaver/issues/1254)) ([5356af5](https://github.com/rom-weaver/rom-weaver/commit/5356af544df84d46d0c338e80e8de96d12796db1))
* note MOD create needs Paper Mario source ([#1230](https://github.com/rom-weaver/rom-weaver/issues/1230)) ([bba5790](https://github.com/rom-weaver/rom-weaver/commit/bba579057d1de602f7e6e40fc26ea9225d6d2e3e))
* retarget guide titles at the searches they already rank for ([#1193](https://github.com/rom-weaver/rom-weaver/issues/1193)) ([f504e37](https://github.com/rom-weaver/rom-weaver/commit/f504e37696011cd6f72bd1bec559f25835048c04))
* state when apply output defaults to CHD for .bin files ([#1153](https://github.com/rom-weaver/rom-weaver/issues/1153)) ([0929620](https://github.com/rom-weaver/rom-weaver/commit/09296206944013fbf3cae1dcd77c3b4cf2262c02))
* state when the CLI picks the CD layout for CHD ([#1181](https://github.com/rom-weaver/rom-weaver/issues/1181)) ([3bd34b2](https://github.com/rom-weaver/rom-weaver/commit/3bd34b2ad9a3ec6618d1b0278067c58d72aa1a09))
* surface compression format choices and converter links ([#1078](https://github.com/rom-weaver/rom-weaver/issues/1078)) ([c326491](https://github.com/rom-weaver/rom-weaver/commit/c32649137076f752d2a6635b2f8613854e435436))

### Developer Experience

* allow automatic size budget increases ([#1216](https://github.com/rom-weaver/rom-weaver/issues/1216)) ([107c41c](https://github.com/rom-weaver/rom-weaver/commit/107c41ce272403d71172065ad362f6145cef15cf))
* drop agent rules duplicated by global instructions ([#1217](https://github.com/rom-weaver/rom-weaver/issues/1217)) ([1e86013](https://github.com/rom-weaver/rom-weaver/commit/1e860139600e775d5363ccbf447b459951da71bc))
* **release:** group highlights into sections ([#1244](https://github.com/rom-weaver/rom-weaver/issues/1244)) ([148978c](https://github.com/rom-weaver/rom-weaver/commit/148978c31c638685fa4cc9873ea0139204da1b5e))
* trim AGENTS.md to rules no other page owns ([#1229](https://github.com/rom-weaver/rom-weaver/issues/1229)) ([ef54b6c](https://github.com/rom-weaver/rom-weaver/commit/ef54b6c084d1328217ba2549214548f6b6fb1f83))

### Dependencies

* bump knip from 6.39.0 to 6.41.0 in /packages/rom-weaver-webapp in the linting group ([#1132](https://github.com/rom-weaver/rom-weaver/issues/1132)) ([94cb2d8](https://github.com/rom-weaver/rom-weaver/commit/94cb2d805fb6e45178b5cdba5efdbe0971dcafad))
* bump lefthook from 2.1.17 to 2.2.1 in the root-npm group ([#1130](https://github.com/rom-weaver/rom-weaver/issues/1130)) ([39fead1](https://github.com/rom-weaver/rom-weaver/commit/39fead16f2be428c70b17b57abd3af33d2f4d8f6))
* bump taiki-e/install-action from 2.87.26 to 2.87.27 in the actions group ([#1135](https://github.com/rom-weaver/rom-weaver/issues/1135)) ([284e4ef](https://github.com/rom-weaver/rom-weaver/commit/284e4efc6b1d9dcca2490ba9443a7067bf878af1))
* bump the other-webapp group across 1 directory with 14 updates ([#1191](https://github.com/rom-weaver/rom-weaver/issues/1191)) ([587be5c](https://github.com/rom-weaver/rom-weaver/commit/587be5c1d4764f3afe5b54156d7d86ed1ff35113))
* bump the rust-dependencies group with 2 updates ([#1134](https://github.com/rom-weaver/rom-weaver/issues/1134)) ([2bdf122](https://github.com/rom-weaver/rom-weaver/commit/2bdf122ceeb7d070e717b20f8c7d6d36530ae5a2))
* bump the rust-dependencies group with 3 updates ([#1190](https://github.com/rom-weaver/rom-weaver/issues/1190)) ([400a4bb](https://github.com/rom-weaver/rom-weaver/commit/400a4bb8f0c705276bac089890e3b751b773511b))
* bump vite from 8.3.3 to 8.3.4 in /packages/rom-weaver-webapp in the build-toolchain group ([#1131](https://github.com/rom-weaver/rom-weaver/issues/1131)) ([9ba3a66](https://github.com/rom-weaver/rom-weaver/commit/9ba3a66f3cdea89ad90ba462e05a172227aba757))

<details>
<summary>Internal</summary>

* address remaining code scanning alerts ([#1209](https://github.com/rom-weaver/rom-weaver/issues/1209)) ([8bf4e15](https://github.com/rom-weaver/rom-weaver/commit/8bf4e152aeb7ceb7e0be23975fb19a56200bce26))
* **agents:** open the Apply route in the webapp smoke driver ([#1136](https://github.com/rom-weaver/rom-weaver/issues/1136)) ([5d19cc8](https://github.com/rom-weaver/rom-weaver/commit/5d19cc8a1d1a46058b35581835f10f832be3c6c4))
* **agents:** wait for an enabled Apply button in the smoke driver ([#1137](https://github.com/rom-weaver/rom-weaver/issues/1137)) ([fe54a62](https://github.com/rom-weaver/rom-weaver/commit/fe54a623aa9589c669d364d74363c1fee7a20544))
* batch Dependabot updates weekly without auto-rebases ([#1186](https://github.com/rom-weaver/rom-weaver/issues/1186)) ([dcace4c](https://github.com/rom-weaver/rom-weaver/commit/dcace4c3524a374929d958a9897260d710fb509d))
* **cli:** reset signal dispositions in termination tests ([#1140](https://github.com/rom-weaver/rom-weaver/issues/1140)) ([4f5d0f2](https://github.com/rom-weaver/rom-weaver/commit/4f5d0f260588b11bdc0ace554b4fc32fa83d04ec))
* expect Applied and a bare download in the prebuilt Docker smoke ([#1185](https://github.com/rom-weaver/rom-weaver/issues/1185)) ([2792079](https://github.com/rom-weaver/rom-weaver/commit/2792079ed12d17e41af845675ebc3f3f4cc591db))
* expect the Checked chip label in the prebuilt Docker smoke ([#1210](https://github.com/rom-weaver/rom-weaver/issues/1210)) ([294cc09](https://github.com/rom-weaver/rom-weaver/commit/294cc09625cb46363cbb259ae7cb0866c6514c2a))
* fold required checks into one gate and narrow PR selection ([#1188](https://github.com/rom-weaver/rom-weaver/issues/1188)) ([7aecf33](https://github.com/rom-weaver/rom-weaver/commit/7aecf33625a8eed31f0de19411721ee827fe9091))
* manage vendor changes as patch queues ([#1242](https://github.com/rom-weaver/rom-weaver/issues/1242)) ([bca01ed](https://github.com/rom-weaver/rom-weaver/commit/bca01edccdc17431ba71d9340f2c9e425200b6de))
* match release screenshots to new labels ([#1259](https://github.com/rom-weaver/rom-weaver/issues/1259)) ([f6f0a0f](https://github.com/rom-weaver/rom-weaver/commit/f6f0a0ff03f95827c713f190f6bcfa335d04ee92))
* **patches:** keep non-EOF xdelta read errors distinct from truncation ([#1158](https://github.com/rom-weaver/rom-weaver/issues/1158)) ([6f484b7](https://github.com/rom-weaver/rom-weaver/commit/6f484b78177ee4a53b270ce17caa61c8f5a01c37))
* pin diff prefixes when selecting mutants ([#1139](https://github.com/rom-weaver/rom-weaver/issues/1139)) ([e2f3bd9](https://github.com/rom-weaver/rom-weaver/commit/e2f3bd9787545b5ec021f2b2c6ed42aa3ea33532))
* run static webapp tests concurrently and compress sidecars async ([#1189](https://github.com/rom-weaver/rom-weaver/issues/1189)) ([2b99450](https://github.com/rom-weaver/rom-weaver/commit/2b994506d86f850d6ac6e0447fffa6cf5ee70eb5))
* split vendor integration patches by concern ([#1255](https://github.com/rom-weaver/rom-weaver/issues/1255)) ([d610def](https://github.com/rom-weaver/rom-weaver/commit/d610def95a934f80a06b8cf068ab217cd1a5e39d))
* **webapp:** await selected Find result visibility ([#1080](https://github.com/rom-weaver/rom-weaver/issues/1080)) ([7fb6f13](https://github.com/rom-weaver/rom-weaver/commit/7fb6f1376560840161300d080c526d409ec0b871))
* **webapp:** budget de/es locale catalogs separately from the main JavaScript ([#1114](https://github.com/rom-weaver/rom-weaver/issues/1114)) ([c028714](https://github.com/rom-weaver/rom-weaver/commit/c02871453b933bd02bf6421f719d073b2437f5c4))
* **webapp:** drop unused second hero line copy ([#1096](https://github.com/rom-weaver/rom-weaver/issues/1096)) ([672079e](https://github.com/rom-weaver/rom-weaver/commit/672079e1ae5cb1248d2ebb0dd44f7a08e44ff5e0))
* **webapp:** raise the WASM Brotli maximum by 10 KB ([#1129](https://github.com/rom-weaver/rom-weaver/issues/1129)) ([b394897](https://github.com/rom-weaver/rom-weaver/commit/b394897aa04405dc175817a4b5cabe37cb55447d))
* **webapp:** refresh measured JavaScript and CSS baselines ([#1115](https://github.com/rom-weaver/rom-weaver/issues/1115)) ([7939a2f](https://github.com/rom-weaver/rom-weaver/commit/7939a2fbcfcb7810d2c57e6ef4d1de9a80a49d0c))
</details>
</details>

## [0.21.0](https://github.com/rom-weaver/rom-weaver/compare/v0.20.1...v0.21.0) (2026-10-10)


### ⚠ BREAKING CHANGES

* rename bundles to weaves ([#1051](https://github.com/rom-weaver/rom-weaver/issues/1051))

### User Experience

* rename bundles to weaves ([#1051](https://github.com/rom-weaver/rom-weaver/issues/1051)) ([5fc15f3](https://github.com/rom-weaver/rom-weaver/commit/5fc15f3f0f89b54e08a82ba6a526a40ed5998c7e))


### Bug Fixes

* preserve bundle compatibility alongside weave ([#1061](https://github.com/rom-weaver/rom-weaver/issues/1061)) ([9898627](https://github.com/rom-weaver/rom-weaver/commit/98986273143eb32968cb9e7bef945652c1c65ef5))
* verify Docker builds and runtime compatibility ([#1062](https://github.com/rom-weaver/rom-weaver/issues/1062)) ([fd341ac](https://github.com/rom-weaver/rom-weaver/commit/fd341ac0028c9059b4cc9744994c1e5323aac1ad))
* **webapp:** send Docker weave redirects to weave-patches ([#1060](https://github.com/rom-weaver/rom-weaver/issues/1060)) ([07bb85a](https://github.com/rom-weaver/rom-weaver/commit/07bb85a6564af74e51c2a87c7050132aeb746cfd))


### Documentation

* add apply workflow video ([#1052](https://github.com/rom-weaver/rom-weaver/issues/1052)) ([9e3f5ae](https://github.com/rom-weaver/rom-weaver/commit/9e3f5ae9f7804c8fc818225d1cc3f2745239f5f2))
* expand README feature pitch ([#1050](https://github.com/rom-weaver/rom-weaver/issues/1050)) ([5e862f2](https://github.com/rom-weaver/rom-weaver/commit/5e862f2beef3ed3e3e02ed07075ce7e9bc9a3013))


### Dependencies

* bump oxlint from 1.86.0 to 1.87.0 in the root-npm group ([#1054](https://github.com/rom-weaver/rom-weaver/issues/1054)) ([3ff9228](https://github.com/rom-weaver/rom-weaver/commit/3ff922833e1460c3a931ad3b3aa477198f2ff724))
* bump taiki-e/install-action from 2.87.25 to 2.87.26 in the actions group ([#1059](https://github.com/rom-weaver/rom-weaver/issues/1059)) ([434e97e](https://github.com/rom-weaver/rom-weaver/commit/434e97e5092084c322270d51f8643bdbceaf624c))
* bump the build-toolchain group in /packages/rom-weaver-webapp with 2 updates ([#1055](https://github.com/rom-weaver/rom-weaver/issues/1055)) ([ad3c386](https://github.com/rom-weaver/rom-weaver/commit/ad3c386ccac7055354e9615ac2969bec95701ac9))
* bump the linting group in /packages/rom-weaver-webapp with 2 updates ([#1056](https://github.com/rom-weaver/rom-weaver/issues/1056)) ([c016ff4](https://github.com/rom-weaver/rom-weaver/commit/c016ff4d2885f9f42a232546e53896699a009be6))
* bump zerocopy from 0.8.59 to 0.8.60 in the rust-dependencies group ([#1057](https://github.com/rom-weaver/rom-weaver/issues/1057)) ([846ff68](https://github.com/rom-weaver/rom-weaver/commit/846ff688df9699a4245df4e521fdc48dd96a2bcc))


### Internal

* refresh README video during releases ([#1053](https://github.com/rom-weaver/rom-weaver/issues/1053)) ([d945dee](https://github.com/rom-weaver/rom-weaver/commit/d945dee7e6a4daac35c461dd363de7ff7f8edfc8))

## [0.20.1](https://github.com/rom-weaver/rom-weaver/releases/tag/v0.20.1) (2026-10-09)

### Highlights

* Installed command-line packages find cheat data automatically. ([#1048](https://github.com/rom-weaver/rom-weaver/issues/1048))
* Find ROM tools through clearer titles and linked guides. ([#1047](https://github.com/rom-weaver/rom-weaver/issues/1047))
* Checksum results label stripped headers as “Header removed.” ([#1046](https://github.com/rom-weaver/rom-weaver/issues/1046))

<details>
<summary>All changes</summary>

[Compare v0.20.0...v0.20.1](https://github.com/rom-weaver/rom-weaver/compare/v0.20.0...v0.20.1)

### User Experience

* improve search discovery for ROM tools ([#1047](https://github.com/rom-weaver/rom-weaver/issues/1047)) ([76cd3db](https://github.com/rom-weaver/rom-weaver/commit/76cd3db9926182b3e3a602981a6dde2a191e6a62))
* rename variant to header removed ([#1046](https://github.com/rom-weaver/rom-weaver/issues/1046)) ([776c889](https://github.com/rom-weaver/rom-weaver/commit/776c889765deb2029afef87a09b42f6edf4558d4))

### Bug Fixes

* **cli:** discover installed cheat data ([#1048](https://github.com/rom-weaver/rom-weaver/issues/1048)) ([c93eef7](https://github.com/rom-weaver/rom-weaver/commit/c93eef7216d67234410464ffd8ec93accc7de4bd))

### Documentation

* fix broken anchors and stale FAQ entry ([#1044](https://github.com/rom-weaver/rom-weaver/issues/1044)) ([fe138ec](https://github.com/rom-weaver/rom-weaver/commit/fe138ec2dedea76589d03f72f115e0171e2d1ec3))

<details>
<summary>Internal</summary>

* reuse cached wasm for eligible arm PR builds ([#1045](https://github.com/rom-weaver/rom-weaver/issues/1045)) ([5a742a3](https://github.com/rom-weaver/rom-weaver/commit/5a742a38dca3e7a8a679bfbae4bfcad743eb5923))
</details>
</details>

## [0.20.0](https://github.com/rom-weaver/rom-weaver/releases/tag/v0.20.0) (2026-10-08)

### Highlights

* PPF Undo now compresses command-line output by default and accepts archives ([#993](https://github.com/rom-weaver/rom-weaver/issues/993))
* Edit saves for 29 more games in Save Editor (still in beta) ([#999](https://github.com/rom-weaver/rom-weaver/issues/999))
* Home page suggests a tool based on the file you have ([#1034](https://github.com/rom-weaver/rom-weaver/issues/1034))
* Fixes that prevent lost ROMs and saves ([#1009](https://github.com/rom-weaver/rom-weaver/issues/1009)) ([#1031](https://github.com/rom-weaver/rom-weaver/issues/1031))
* Safer Trim output in Trim (still in beta) ([#997](https://github.com/rom-weaver/rom-weaver/issues/997)) ([#995](https://github.com/rom-weaver/rom-weaver/issues/995))
* Phone dock swaps Controls for Identify ([#1027](https://github.com/rom-weaver/rom-weaver/issues/1027))
* Try a sample game lookup in Identify, Apply and Bundle ([#1025](https://github.com/rom-weaver/rom-weaver/issues/1025))
* Each page's sample link now says what it does ([#1035](https://github.com/rom-weaver/rom-weaver/issues/1035))
* Simpler Apply and Bundle options; guides can now change the form ([#1020](https://github.com/rom-weaver/rom-weaver/issues/1020))
* Guide Continue button loads the practice files for you ([#983](https://github.com/rom-weaver/rom-weaver/issues/983))
* Search lists tools and guides before games ([#1026](https://github.com/rom-weaver/rom-weaver/issues/1026))
* New tutorial: apply two patches to a CHD ([#1016](https://github.com/rom-weaver/rom-weaver/issues/1016))
* What's new shows short highlights per release ([#1032](https://github.com/rom-weaver/rom-weaver/issues/1032))
* Keyboard focus stays put after skip links and Settings ([#994](https://github.com/rom-weaver/rom-weaver/issues/994))
* Smaller app downloads ([#1006](https://github.com/rom-weaver/rom-weaver/issues/1006))
* macOS install now defaults to the install script ([#1036](https://github.com/rom-weaver/rom-weaver/issues/1036))
* Installers verify downloads before unpacking ([#1031](https://github.com/rom-weaver/rom-weaver/issues/1031))
* 32-bit Windows command-line builds work again ([#1013](https://github.com/rom-weaver/rom-weaver/issues/1013))
* Very long cheat file names no longer slow things down ([#1014](https://github.com/rom-weaver/rom-weaver/issues/1014))
* Pages refresh promptly after each update ([#1004](https://github.com/rom-weaver/rom-weaver/issues/1004))
* AI agents get Markdown pages and clear content permissions ([#998](https://github.com/rom-weaver/rom-weaver/issues/998)) ([#996](https://github.com/rom-weaver/rom-weaver/issues/996))
* Theme button shows a badge while it follows your system ([#1043](https://github.com/rom-weaver/rom-weaver/issues/1043))

### ⚠ BREAKING CHANGES

* release PPF undo with archive workflows ([#993](https://github.com/rom-weaver/rom-weaver/issues/993))

<details>
<summary>All changes</summary>

[Compare v0.19.1...v0.20.0](https://github.com/rom-weaver/rom-weaver/compare/v0.19.1...v0.20.0)

### Features

* release PPF undo with archive workflows ([#993](https://github.com/rom-weaver/rom-weaver/issues/993)) ([764d458](https://github.com/rom-weaver/rom-weaver/commit/764d458a73a5bac7c691e783080eaf1d0ebca30b))
* **save:** add 29 game save editors ([#999](https://github.com/rom-weaver/rom-weaver/issues/999)) ([0272ef8](https://github.com/rom-weaver/rom-weaver/commit/0272ef8d20faa06cc2ed66cf2a3501a67cd68b52))
* serve cached Markdown to agents ([#998](https://github.com/rom-weaver/rom-weaver/issues/998)) ([0ed32cc](https://github.com/rom-weaver/rom-weaver/commit/0ed32cc87bf1c8294be1d6f50a0e347f4800effb))

### User Experience

* compact apply options and checks ([#1020](https://github.com/rom-weaver/rom-weaver/issues/1020)) ([45d89ea](https://github.com/rom-weaver/rom-weaver/commit/45d89eac5d2c94c1cbe3df43c868af1c890b649b))
* default macOS visitors to the install script ([#1036](https://github.com/rom-weaver/rom-weaver/issues/1036)) ([7e9c3e3](https://github.com/rom-weaver/rom-weaver/commit/7e9c3e31569e458707a3587c2886b4edc6e559fe))
* guide home visitors by the file they have ([#1034](https://github.com/rom-weaver/rom-weaver/issues/1034)) ([7f35152](https://github.com/rom-weaver/rom-weaver/commit/7f351520ddfdeac69743b79ad06fdb7fbfd5b3eb))
* offer sample identification across workflows ([#1025](https://github.com/rom-weaver/rom-weaver/issues/1025)) ([7bb2f37](https://github.com/rom-weaver/rom-weaver/commit/7bb2f376a8b327f467e7f530ef345f3c99269705))
* rank games last in global search ([#1026](https://github.com/rom-weaver/rom-weaver/issues/1026)) ([50f0648](https://github.com/rom-weaver/rom-weaver/commit/50f0648983d9f46257dd521beed3b91973832e3f))
* show only highlights on What's new and link releases ([#1032](https://github.com/rom-weaver/rom-weaver/issues/1032)) ([78c4e73](https://github.com/rom-weaver/rom-weaver/commit/78c4e7312d29a42ce0207c235591cea257c19459))
* **webapp:** give the theme's Match system choice its own auto mark ([#1043](https://github.com/rom-weaver/rom-weaver/issues/1043)) ([85caf4a](https://github.com/rom-weaver/rom-weaver/commit/85caf4a3f23f4c5f219810e3aff802a1cf122fb9))
* **webapp:** let guide Continue load the practice files ([#983](https://github.com/rom-weaver/rom-weaver/issues/983)) ([908e239](https://github.com/rom-weaver/rom-weaver/commit/908e2394af79797264ebb07b87ca07653a235b55))
* **webapp:** name each page's sample link ([#1035](https://github.com/rom-weaver/rom-weaver/issues/1035)) ([6e2d561](https://github.com/rom-weaver/rom-weaver/commit/6e2d5616414cd58a27966c57d4ac475730a50bc1))
* **webapp:** swap phone dock controls for identify ([#1027](https://github.com/rom-weaver/rom-weaver/issues/1027)) ([486c053](https://github.com/rom-weaver/rom-weaver/commit/486c05356d5e2d97170bb61bedb1e3486a712bf2))

### Bug Fixes

* **docs:** restore cropped screenshots and sync their sizes ([#1038](https://github.com/rom-weaver/rom-weaver/issues/1038)) ([7f5abac](https://github.com/rom-weaver/rom-weaver/commit/7f5abac320a7ecf1ecae6700c5b113460e672c6d))
* **lzma:** expose Windows condition-variable declarations ([#1013](https://github.com/rom-weaver/rom-weaver/issues/1013)) ([ea1a3cf](https://github.com/rom-weaver/rom-weaver/commit/ea1a3cf76922f0cfa57ab0c19f578c06040a150a))
* preserve page browser revalidation ([#1004](https://github.com/rom-weaver/rom-weaver/issues/1004)) ([f717f72](https://github.com/rom-weaver/rom-weaver/commit/f717f720d4c388ad5ef2fdc91d613f7c7558aaed))
* preserve saves and enforce release checks ([#1031](https://github.com/rom-weaver/rom-weaver/issues/1031)) ([52027fd](https://github.com/rom-weaver/rom-weaver/commit/52027fd61ee97b43ba02829e78a75ea098acbfe2))
* prevent ROM and save data loss ([#1009](https://github.com/rom-weaver/rom-weaver/issues/1009)) ([2ba29fc](https://github.com/rom-weaver/rom-weaver/commit/2ba29fc17bf746f910411b45ac7b2985034a2603))
* publish prod-only content permissions ([#996](https://github.com/rom-weaver/rom-weaver/issues/996)) ([e8e16e7](https://github.com/rom-weaver/rom-weaver/commit/e8e16e7043e413ba56ce1ffb600e383b75b1d1c3))
* **trim:** preserve data and output formats ([#997](https://github.com/rom-weaver/rom-weaver/issues/997)) ([d3af5d8](https://github.com/rom-weaver/rom-weaver/commit/d3af5d8808bc4166759aef02a7f2e7728493e3bc))
* **webapp:** improve search discovery ([#1016](https://github.com/rom-weaver/rom-weaver/issues/1016)) ([283e6a4](https://github.com/rom-weaver/rom-weaver/commit/283e6a490ed9255fa29db889ade7d6e3cb7aadb8))

### Security

* fix code-scanning regex findings ([#1014](https://github.com/rom-weaver/rom-weaver/issues/1014)) ([ae44672](https://github.com/rom-weaver/rom-weaver/commit/ae4467224e325be65ab5ead576d93764141e1f6f))
* **trim:** protect XISO rebuilds ([#995](https://github.com/rom-weaver/rom-weaver/issues/995)) ([7804c1f](https://github.com/rom-weaver/rom-weaver/commit/7804c1fbe73c20412bf7a0b8478c5be735031533))

### Accessibility

* **webapp:** preserve keyboard navigation focus ([#994](https://github.com/rom-weaver/rom-weaver/issues/994)) ([ce8d266](https://github.com/rom-weaver/rom-weaver/commit/ce8d266f8ba7857ede8b64ac74e6238c4c368a1d))

### Performance Improvements

* reduce shipped webapp asset sizes ([#1006](https://github.com/rom-weaver/rom-weaver/issues/1006)) ([0b65b84](https://github.com/rom-weaver/rom-weaver/commit/0b65b84ce8a0cdbafa07d20305d3526b552bfa61))

### Reverts

* remove merge queue support ([#990](https://github.com/rom-weaver/rom-weaver/issues/990)) ([9a906e6](https://github.com/rom-weaver/rom-weaver/commit/9a906e6d3bed0b469bc61ee57ba4a6450caa6e6f))

### Documentation

* capture whole screens so screenshots never stretch ([#1033](https://github.com/rom-weaver/rom-weaver/issues/1033)) ([623135f](https://github.com/rom-weaver/rom-weaver/commit/623135f616f31147726a8ad723a1c673d57c817d))
* load agent references by task ([#1015](https://github.com/rom-weaver/rom-weaver/issues/1015)) ([520b4be](https://github.com/rom-weaver/rom-weaver/commit/520b4be3219ed5b3cd63caf3ec64a0b6251a8b67))
* **seo:** clarify browser ROM testing ([#984](https://github.com/rom-weaver/rom-weaver/issues/984)) ([7a43928](https://github.com/rom-weaver/rom-weaver/commit/7a4392800965970795160769f2ba42571e51f032))

### Dependencies

* bump lefthook from 2.1.15 to 2.1.16 in the root-npm group ([#1000](https://github.com/rom-weaver/rom-weaver/issues/1000)) ([9287aba](https://github.com/rom-weaver/rom-weaver/commit/9287aba95796b7eefd4690ed12cfe39642026d0f))
* bump lefthook from 2.1.16 to 2.1.17 in the root-npm group ([#1039](https://github.com/rom-weaver/rom-weaver/issues/1039)) ([139632c](https://github.com/rom-weaver/rom-weaver/commit/139632c6eab5ddddb23fa3272b81f2569f0eb407))
* bump lucide-react from 1.49.0 to 1.51.0 in /packages/rom-weaver-webapp in the other-webapp group ([#1021](https://github.com/rom-weaver/rom-weaver/issues/1021)) ([558be42](https://github.com/rom-weaver/rom-weaver/commit/558be42b9b5acd24cf5b93382038516815e2668f))
* bump lucide-react from 1.51.0 to 1.52.0 in /packages/rom-weaver-webapp in the other-webapp group ([#1040](https://github.com/rom-weaver/rom-weaver/issues/1040)) ([c74d484](https://github.com/rom-weaver/rom-weaver/commit/c74d484c5d9113087e6f5013e95651ff8588d217))
* bump rustls from 0.23.42 to 0.23.45 ([#1029](https://github.com/rom-weaver/rom-weaver/issues/1029)) ([2f922e2](https://github.com/rom-weaver/rom-weaver/commit/2f922e259813948a668804e6410e5c9cb163020f))
* bump shell-quote from 1.10.0 to 1.12.0 in /packages/rom-weaver-webapp ([#1030](https://github.com/rom-weaver/rom-weaver/issues/1030)) ([f011e72](https://github.com/rom-weaver/rom-weaver/commit/f011e723e07d2d47d84e202aefac7d953aed5482))
* bump smol-toml from 1.8.0 to 1.9.0 in /packages/rom-weaver-webapp ([#1017](https://github.com/rom-weaver/rom-weaver/issues/1017)) ([30cb418](https://github.com/rom-weaver/rom-weaver/commit/30cb418dd96cdafb8a77b4bdf409f954b9438e12))
* bump source-map-js from 1.2.1 to 1.2.2 in /packages/rom-weaver-webapp ([#1018](https://github.com/rom-weaver/rom-weaver/issues/1018)) ([d9686f7](https://github.com/rom-weaver/rom-weaver/commit/d9686f7394b0ab50e0bacf435368c67490378580))
* bump taiki-e/install-action from 2.87.22 to 2.87.24 in the actions group across 1 directory ([#1023](https://github.com/rom-weaver/rom-weaver/issues/1023)) ([4b82f49](https://github.com/rom-weaver/rom-weaver/commit/4b82f49239d1d936eca9015e7a7cd1b331053978))
* bump taiki-e/install-action from 2.87.24 to 2.87.25 in the actions group ([#1041](https://github.com/rom-weaver/rom-weaver/issues/1041)) ([d4c3b0b](https://github.com/rom-weaver/rom-weaver/commit/d4c3b0b71290dddaa132281a2080aab1f21e3361))
* bump the build-toolchain group in /packages/rom-weaver-webapp with 5 updates ([#1001](https://github.com/rom-weaver/rom-weaver/issues/1001)) ([9478f92](https://github.com/rom-weaver/rom-weaver/commit/9478f92cf722201ee41512c577445aaa2459d909))
* bump the linting group in /packages/rom-weaver-webapp with 2 updates ([#1002](https://github.com/rom-weaver/rom-weaver/issues/1002)) ([27fa28a](https://github.com/rom-weaver/rom-weaver/commit/27fa28a41366ff9461a1bc7763e0dc5af180e2f5))
* bump the other-webapp group across 1 directory with 8 updates ([#1003](https://github.com/rom-weaver/rom-weaver/issues/1003)) ([fb276dd](https://github.com/rom-weaver/rom-weaver/commit/fb276ddaf8f2fab900a60b735aa1fa3fa9b4d588))
* bump the rust-dependencies group with 2 updates ([#1022](https://github.com/rom-weaver/rom-weaver/issues/1022)) ([a92179f](https://github.com/rom-weaver/rom-weaver/commit/a92179f9dbb419aa761c0a3eaf71d52a9052049c))
* bump vite-plugin-pwa from 1.3.0 to 2.0.0 in /packages/rom-weaver-webapp in the build-toolchain group ([#1028](https://github.com/rom-weaver/rom-weaver/issues/1028)) ([4b4d121](https://github.com/rom-weaver/rom-weaver/commit/4b4d12109400c925a61fa182e36c347bbfff546a))

<details>
<summary>Internal</summary>

* add independent correctness signals ([#1005](https://github.com/rom-weaver/rom-weaver/issues/1005)) ([51ea4e9](https://github.com/rom-weaver/rom-weaver/commit/51ea4e9d00067519011d9e84fc29da19c0168173))
* move native full matrix to a nightly and cut a runner hop ([#985](https://github.com/rom-weaver/rom-weaver/issues/985)) ([6e7f020](https://github.com/rom-weaver/rom-weaver/commit/6e7f020c8e6e9c2fff153caf82d30f01c68e7388))
* report empty mutation diffs as no evidence ([db9853e](https://github.com/rom-weaver/rom-weaver/commit/db9853e107720931404f748ceb97926f5021d254))
* report empty mutation diffs as no evidence ([#1011](https://github.com/rom-weaver/rom-weaver/issues/1011)) ([1091121](https://github.com/rom-weaver/rom-weaver/commit/1091121109636cd3033bcf7f4142233aceff0564))
* retain wasm cache and docker samples ([#1019](https://github.com/rom-weaver/rom-weaver/issues/1019)) ([e4debc9](https://github.com/rom-weaver/rom-weaver/commit/e4debc965cbebd868a0362023dfb19935a2ef846))
* retry transient Cloudflare cache reads ([#982](https://github.com/rom-weaver/rom-weaver/issues/982)) ([e6aa055](https://github.com/rom-weaver/rom-weaver/commit/e6aa05525ee93c30db392ee5aea96badd05bfa0f))
* run CodeQL nightly ([81ccc5f](https://github.com/rom-weaver/rom-weaver/commit/81ccc5f541b37e06cc03f29c1b196b87008b521f))
* run quality signals nightly ([6f38602](https://github.com/rom-weaver/rom-weaver/commit/6f3860258170ec07997494626c71b869c6d32288))
* run quality signals nightly ([#1010](https://github.com/rom-weaver/rom-weaver/issues/1010)) ([1e0daf8](https://github.com/rom-weaver/rom-weaver/commit/1e0daf825e53fdf6846b77f65f6993e8651aa7b6))
* serialize main validation runs ([f3479f4](https://github.com/rom-weaver/rom-weaver/commit/f3479f42183dc38c52a887587be7698030f4ebf2))
* shallow-clone changes and rust-lint instead of fetching full history ([#986](https://github.com/rom-weaver/rom-weaver/issues/986)) ([1fd372c](https://github.com/rom-weaver/rom-weaver/commit/1fd372c40eaa5c6b1a786542e72fe3076569210b))
* shorten setup and overlap main validation ([#1008](https://github.com/rom-weaver/rom-weaver/issues/1008)) ([7478027](https://github.com/rom-weaver/rom-weaver/commit/74780279561af528804aa06d2d4ccb90b6edcf37))
* support merge queue checks ([#987](https://github.com/rom-weaver/rom-weaver/issues/987)) ([fbf8d0f](https://github.com/rom-weaver/rom-weaver/commit/fbf8d0f98326df46efcde06f4a19c84ed8f39c22))
* trial workspace artifacts for wasm builds ([#1007](https://github.com/rom-weaver/rom-weaver/issues/1007)) ([81026ad](https://github.com/rom-weaver/rom-weaver/commit/81026adb59cb02cccdcd9ed0879e16b283610dc6))
* wait for Apply patch checks before release screenshots ([#1042](https://github.com/rom-weaver/rom-weaver/issues/1042)) ([ed205a0](https://github.com/rom-weaver/rom-weaver/commit/ed205a0e28b55b7572c1a0dea950ccdeb8ded03f))
* **webapp:** stabilize timing and E2E selectors ([#991](https://github.com/rom-weaver/rom-weaver/issues/991)) ([95111a3](https://github.com/rom-weaver/rom-weaver/commit/95111a378938ce8b64b911f0ff5c59a93bb2bb26))
</details>
</details>

## [0.19.1](https://github.com/rom-weaver/rom-weaver/compare/v0.19.0...v0.19.1) (2026-10-04)

### Highlights

* Walk through guided Apply with your own files or optional practice files, with clearer Simple and Detailed views and better phone guidance ([#968](https://github.com/rom-weaver/rom-weaver/issues/968)) ([#978](https://github.com/rom-weaver/rom-weaver/issues/978))
* See save previews, checksum variants, and useful no-op results in CLI output ([#975](https://github.com/rom-weaver/rom-weaver/issues/975))
* Follow terminal progress and consume consistent JSONL cancellation and error details ([#974](https://github.com/rom-weaver/rom-weaver/issues/974))
* Preview raw-ROM patch output correctly and see format warnings only once ([#973](https://github.com/rom-weaver/rom-weaver/issues/973))
* Rebuild large GD-ROM tracks with correct extended sector addresses ([#977](https://github.com/rom-weaver/rom-weaver/issues/977))
* Find clearer workflow guides, more visible help links, and updated English, German, and Spanish wording ([#970](https://github.com/rom-weaver/rom-weaver/issues/970)) ([#972](https://github.com/rom-weaver/rom-weaver/issues/972)) ([#969](https://github.com/rom-weaver/rom-weaver/issues/969))

<details>
<summary>All changes</summary>

### User Experience

* **seo:** clarify ROM workflows and discovery ([#970](https://github.com/rom-weaver/rom-weaver/issues/970)) ([a10c9b4](https://github.com/rom-weaver/rom-weaver/commit/a10c9b4b4bd580a371156d46f8f78951fc59f573))
* **webapp:** explain Simple and Detailed views in the guided workbench ([#968](https://github.com/rom-weaver/rom-weaver/issues/968)) ([2752cfe](https://github.com/rom-weaver/rom-weaver/commit/2752cfef16fbee30846fb7e607a060dc26ff3c83))
* **webapp:** let guided Apply wait for the reader's files ([#978](https://github.com/rom-weaver/rom-weaver/issues/978)) ([9db4338](https://github.com/rom-weaver/rom-weaver/commit/9db43389bc9c40539ec81fe1ebd1978b3a698cef))
* **webapp:** put hero help links on one line and emphasise "New here?" ([#972](https://github.com/rom-weaver/rom-weaver/issues/972)) ([09dcb31](https://github.com/rom-weaver/rom-weaver/commit/09dcb31ce24c93316a35a892feb411d2e098b49b))

### Bug Fixes

* **cli:** align transform plans and feedback ([#973](https://github.com/rom-weaver/rom-weaver/issues/973)) ([6f1fb94](https://github.com/rom-weaver/rom-weaver/commit/6f1fb949c179b2e35f638bddde45947dad699e8d))
* **cli:** make output contracts consistent ([#974](https://github.com/rom-weaver/rom-weaver/issues/974)) ([7bcb48b](https://github.com/rom-weaver/rom-weaver/commit/7bcb48bda5dc74a7b509f7721668cf3bdc966c75))
* **cli:** retain requested human results ([#975](https://github.com/rom-weaver/rom-weaver/issues/975)) ([803201a](https://github.com/rom-weaver/rom-weaver/commit/803201aca27d259da406dc33c354b0655c698f0f))
* **gdrom:** preserve extended sector addresses ([#977](https://github.com/rom-weaver/rom-weaver/issues/977)) ([1c00c88](https://github.com/rom-weaver/rom-weaver/commit/1c00c88481e34ae10a5df70658f0f5e004b648b4))
* **webapp:** fit docs search within its budget ([#980](https://github.com/rom-weaver/rom-weaver/issues/980)) ([960c510](https://github.com/rom-weaver/rom-weaver/commit/960c5101f239dd260624591c7dab588e071e1480))

### Localization

* **webapp:** ship reworded English copy and keep en.po in sync ([#969](https://github.com/rom-weaver/rom-weaver/issues/969)) ([4e6dd6e](https://github.com/rom-weaver/rom-weaver/commit/4e6dd6e4889e395f39de21c3c2b814f33f391b03))

### Developer Experience

* catch asset size failures in local ci ([#976](https://github.com/rom-weaver/rom-weaver/issues/976)) ([14d7493](https://github.com/rom-weaver/rom-weaver/commit/14d7493ad6a918bc019f25f1705befef41d6190c))
* catch CI failures before browser checks ([#979](https://github.com/rom-weaver/rom-weaver/issues/979)) ([5b22495](https://github.com/rom-weaver/rom-weaver/commit/5b224956271a40128cd304efbd9d5dbb1fb859c8))

<details>
<summary>Internal</summary>

* harden browser checks and captures ([#971](https://github.com/rom-weaver/rom-weaver/issues/971)) ([bee4659](https://github.com/rom-weaver/rom-weaver/commit/bee46593b2883b832518bc323ac559491227fde2))
</details>
</details>

## [0.19.0](https://github.com/rom-weaver/rom-weaver/compare/v0.18.0...v0.19.0) (2026-10-04)

### Highlights

* Edit saves for 27 more games ([#947](https://github.com/rom-weaver/rom-weaver/issues/947)) ([#954](https://github.com/rom-weaver/rom-weaver/issues/954))
* Inspect cheat database records from Identify ([#966](https://github.com/rom-weaver/rom-weaver/issues/966))
* Create patches from cheats without enabling advanced mode ([#966](https://github.com/rom-weaver/rom-weaver/issues/966))
* Try guided samples for applying and creating cheat patches ([#966](https://github.com/rom-weaver/rom-weaver/issues/966))

<details>
<summary>All changes</summary>

### Features

* **cheats:** add inspection and guided samples ([#966](https://github.com/rom-weaver/rom-weaver/issues/966)) ([962e30e](https://github.com/rom-weaver/rom-weaver/commit/962e30ef9b7c7775b4f8c5833dbb7d863df4e31a))
* **save:** add 21 more game editors ([#947](https://github.com/rom-weaver/rom-weaver/issues/947)) ([3f3e5ed](https://github.com/rom-weaver/rom-weaver/commit/3f3e5edcdce29ac9932662e29b304f2840e641e7))
* **save:** add six more game editors ([#954](https://github.com/rom-weaver/rom-weaver/issues/954)) ([0d0ac51](https://github.com/rom-weaver/rom-weaver/commit/0d0ac51c6b8c7b039317db3ebb8f555c8528ebff))
</details>

## [0.18.0](https://github.com/rom-weaver/rom-weaver/compare/v0.17.0...v0.18.0) (2026-10-03)

### Highlights

* Breaking: initialize `error_kind` in Rust `OperationReport` struct literals ([#886](https://github.com/rom-weaver/rom-weaver/issues/886))
* Compress, extract, and checksum files with dedicated browser tools ([#919](https://github.com/rom-weaver/rom-weaver/issues/919)) ([#878](https://github.com/rom-weaver/rom-weaver/issues/878)) ([#937](https://github.com/rom-weaver/rom-weaver/issues/937))
* Try beta save editors for supported games and test edited saves with ROMs ([#879](https://github.com/rom-weaver/rom-weaver/issues/879)) ([#914](https://github.com/rom-weaver/rom-weaver/issues/914)) ([#941](https://github.com/rom-weaver/rom-weaver/issues/941))
* Use cheats out of beta, order them alongside patches, and bake more native cheat code formats into ROMs ([#877](https://github.com/rom-weaver/rom-weaver/issues/877)) ([#926](https://github.com/rom-weaver/rom-weaver/issues/926))
* Use improved mobile and desktop interfaces with Simple and Detailed views, a settings console, and dedicated documentation navigation ([#860](https://github.com/rom-weaver/rom-weaver/issues/860)) ([#946](https://github.com/rom-weaver/rom-weaver/issues/946)) ([#938](https://github.com/rom-weaver/rom-weaver/issues/938)) ([#955](https://github.com/rom-weaver/rom-weaver/issues/955))
* Use MCP support for public reference data and WebMCP support for local browser workflows ([#945](https://github.com/rom-weaver/rom-weaver/issues/945))

### ⚠ BREAKING CHANGES

* **core:** preserve report error kinds ([#886](https://github.com/rom-weaver/rom-weaver/issues/886))

<details>
<summary>All changes</summary>

### Features

* add homepage discovery link headers ([#944](https://github.com/rom-weaver/rom-weaver/issues/944)) ([afd29a0](https://github.com/rom-weaver/rom-weaver/commit/afd29a0833862605605f714ce6017d1fdedd2a77))
* **cheats:** bake more native code formats ([#926](https://github.com/rom-weaver/rom-weaver/issues/926)) ([92b2410](https://github.com/rom-weaver/rom-weaver/commit/92b2410d21a2b0de1e35acd1689d519c3537e9aa))
* **cheats:** disable cheats for unsupported systems ([#929](https://github.com/rom-weaver/rom-weaver/issues/929)) ([5eab706](https://github.com/rom-weaver/rom-weaver/commit/5eab706ef6859e9970a8f1232166ae7c4ad568a8))
* **core:** preserve report error kinds ([#886](https://github.com/rom-weaver/rom-weaver/issues/886)) ([35ec0da](https://github.com/rom-weaver/rom-weaver/commit/35ec0da58ecb15d361752cabbbb2bb4e3ab206b4))
* **docs:** add a dedicated reading layout ([#938](https://github.com/rom-weaver/rom-weaver/issues/938)) ([62bbd81](https://github.com/rom-weaver/rom-weaver/commit/62bbd81f2428dbe0693eb16f95e1e348e694e683))
* **docs:** add ROM compression guides ([#925](https://github.com/rom-weaver/rom-weaver/issues/925)) ([34e79d4](https://github.com/rom-weaver/rom-weaver/commit/34e79d4ab83ad14efb3d3dc94ab4bb699758e200))
* **save:** add shared rust save schemas ([#914](https://github.com/rom-weaver/rom-weaver/issues/914)) ([903ac7d](https://github.com/rom-weaver/rom-weaver/commit/903ac7dc7498d42e336640383c054ff787c7ddea))
* **save:** add three more game save editors ([#941](https://github.com/rom-weaver/rom-weaver/issues/941)) ([9bf3255](https://github.com/rom-weaver/rom-weaver/commit/9bf3255d0db12ab151a1fdcdbd680a50537cfe0d))
* **save:** edit supported game saves and test with ROMs ([#879](https://github.com/rom-weaver/rom-weaver/issues/879)) ([9732ef3](https://github.com/rom-weaver/rom-weaver/commit/9732ef3cde0e2be0d3fad327c4427f776216d2be))
* **webapp:** add a file checksum page ([#937](https://github.com/rom-weaver/rom-weaver/issues/937)) ([b44e1f0](https://github.com/rom-weaver/rom-weaver/commit/b44e1f0e9cbbedcde4beca941e861116ff6e4f5a))
* **webapp:** add a standalone compress tool ([#919](https://github.com/rom-weaver/rom-weaver/issues/919)) ([5fc0eee](https://github.com/rom-weaver/rom-weaver/commit/5fc0eee7b3b3e565c86eea5fae665a3e12cc6363))
* **webapp:** add extract tool ([#878](https://github.com/rom-weaver/rom-weaver/issues/878)) ([a84be65](https://github.com/rom-weaver/rom-weaver/commit/a84be659235b4d0dc532f438c2595efcf87790bd))
* **webapp:** add ordered cheat steps to Apply ([#877](https://github.com/rom-weaver/rom-weaver/issues/877)) ([e26c598](https://github.com/rom-weaver/rom-weaver/commit/e26c5980721e2681f87ac0dac39022cd2c0525d0))
* **webapp:** add simple and detailed workflow views ([#860](https://github.com/rom-weaver/rom-weaver/issues/860)) ([ed7f289](https://github.com/rom-weaver/rom-weaver/commit/ed7f289f93e60f0c80b181f44e687aa91dca2f6a))
* **webapp:** dock mobile docs navigation above the phone dock ([#955](https://github.com/rom-weaver/rom-weaver/issues/955)) ([650d00e](https://github.com/rom-weaver/rom-weaver/commit/650d00e8b512d289b70fd6d1d0a91ffde58724e6))
* **webapp:** expose WebMCP workflows and MCP discovery ([#945](https://github.com/rom-weaver/rom-weaver/issues/945)) ([d97627c](https://github.com/rom-weaver/rom-weaver/commit/d97627c09408da968cda8fae94b790df255fee74))
* **webapp:** improve browser ROM SEO ([#918](https://github.com/rom-weaver/rom-weaver/issues/918)) ([b1190ca](https://github.com/rom-weaver/rom-weaver/commit/b1190ca553bc6892a99f369d10a2874c2a1f4b40))
* **webapp:** merge card drawers into the card ([#930](https://github.com/rom-weaver/rom-weaver/issues/930)) ([fef370b](https://github.com/rom-weaver/rom-weaver/commit/fef370bac9787635b30e91dbb0fd7d465a9952f9))
* **webapp:** publish auth.md access discovery ([#943](https://github.com/rom-weaver/rom-weaver/issues/943)) ([46a92c8](https://github.com/rom-weaver/rom-weaver/commit/46a92c86e182169ce5fd1439f67fe4c2d1ed1da7))
* **webapp:** refresh bundle workflow ([#905](https://github.com/rom-weaver/rom-weaver/issues/905)) ([1419367](https://github.com/rom-weaver/rom-weaver/commit/141936756a49c8e8913c215922e942c3c7ae65a2))
* **webapp:** reuse Identify for cheat games ([#916](https://github.com/rom-weaver/rom-weaver/issues/916)) ([f410c1e](https://github.com/rom-weaver/rom-weaver/commit/f410c1ef9ba30781a6ada347396175ebce66e115))
* **webapp:** show patch type in checks ([#907](https://github.com/rom-weaver/rom-weaver/issues/907)) ([1128b23](https://github.com/rom-weaver/rom-weaver/commit/1128b23c087ea2d0b01862cc9cf3ad5604934c2a))
* **webapp:** show workflow guide links on every page ([#928](https://github.com/rom-weaver/rom-weaver/issues/928)) ([691f479](https://github.com/rom-weaver/rom-weaver/commit/691f479303b8451958eb1f3014cd9babe759a6c2))
* **webapp:** turn diagnostics into a settings console ([#946](https://github.com/rom-weaver/rom-weaver/issues/946)) ([980ed8d](https://github.com/rom-weaver/rom-weaver/commit/980ed8d66caa4b0056a47cfbddde6d3130f44011))

### Bug Fixes

* **chd:** skip cd codecs for incompressible hunks ([#927](https://github.com/rom-weaver/rom-weaver/issues/927)) ([bd83b89](https://github.com/rom-weaver/rom-weaver/commit/bd83b89231421a3abc437d27979992496bae2766))
* **ci:** allow Claude commits in CLA gate ([#904](https://github.com/rom-weaver/rom-weaver/issues/904)) ([50daad7](https://github.com/rom-weaver/rom-weaver/commit/50daad77b5e142c0515dc5e5e5ba5f40013b5fcd))
* **ci:** check CLI man page manifests on PRs ([#900](https://github.com/rom-weaver/rom-weaver/issues/900)) ([d91b19e](https://github.com/rom-weaver/rom-weaver/commit/d91b19e3938fd15fa6ef33c72b9ca556389b9e59))
* protect ROM inputs and bound allocations ([#912](https://github.com/rom-weaver/rom-weaver/issues/912)) ([223a6bf](https://github.com/rom-weaver/rom-weaver/commit/223a6bf626c1b8387f0ed33f17963b236584dbe3))
* **pwa:** cache offline docs per browser ([#965](https://github.com/rom-weaver/rom-weaver/issues/965)) ([de3b2d2](https://github.com/rom-weaver/rom-weaver/commit/de3b2d228bd7ff7e5b06ea55ca0b0d1bc1e83e74))
* **webapp:** localize settings labels ([#915](https://github.com/rom-weaver/rom-weaver/issues/915)) ([d3a3e10](https://github.com/rom-weaver/rom-weaver/commit/d3a3e101fedc63267cc51bf50a1db5324e6c8f97))
* **webapp:** remove noisy localizer trace ([#940](https://github.com/rom-weaver/rom-weaver/issues/940)) ([51cd52a](https://github.com/rom-weaver/rom-weaver/commit/51cd52a278deaeedf8891daff0aea9284266737f))
* **webapp:** shorten sample download label ([#906](https://github.com/rom-weaver/rom-weaver/issues/906)) ([e5a5673](https://github.com/rom-weaver/rom-weaver/commit/e5a56739ee2570ebfc5429a5ade72d3791454947))
* **webapp:** stage one ROM input per run ([#887](https://github.com/rom-weaver/rom-weaver/issues/887)) ([79f2cfa](https://github.com/rom-weaver/rom-weaver/commit/79f2cfa23038673633c4eaa443b02cd53fe2425a))
* **webapp:** unblock browser release checks ([#958](https://github.com/rom-weaver/rom-weaver/issues/958)) ([335e810](https://github.com/rom-weaver/rom-weaver/commit/335e8107f648c0abaf992bf08979630582f21f1e))
* **webapp:** unify patch input and track selection ([#859](https://github.com/rom-weaver/rom-weaver/issues/859)) ([e9bfa26](https://github.com/rom-weaver/rom-weaver/commit/e9bfa266c36ed630e9ae45394444fba916333f2c))
* **webapp:** wait for staged ROM before cheat checks ([#917](https://github.com/rom-weaver/rom-weaver/issues/917)) ([0e60c12](https://github.com/rom-weaver/rom-weaver/commit/0e60c12440c36fdacbab8b2c2c2cf7df27698630))

### Documentation

* cover features and refresh browser guides ([#908](https://github.com/rom-weaver/rom-weaver/issues/908)) ([ba6ebee](https://github.com/rom-weaver/rom-weaver/commit/ba6ebeeca4856757fa4dbedbbc2c48042021b55d))
* **webapp:** expand format and conversion guides ([#957](https://github.com/rom-weaver/rom-weaver/issues/957)) ([6357c60](https://github.com/rom-weaver/rom-weaver/commit/6357c60e97b2e5c3ecf887a72570f4318c3c3077))

### Dependencies

* bump lefthook from 2.1.14 to 2.1.15 in the root-npm group ([#960](https://github.com/rom-weaver/rom-weaver/issues/960)) ([234a4ae](https://github.com/rom-weaver/rom-weaver/commit/234a4aefe43df58ccb3fd49c889c9c68d64dc97b))
* bump the other-webapp group in /packages/rom-weaver-webapp with 2 updates ([#961](https://github.com/rom-weaver/rom-weaver/issues/961)) ([b99d199](https://github.com/rom-weaver/rom-weaver/commit/b99d199e6037d1e3fb2d10bb21d3cbc3f8433e7b))

<details>
<summary>Internal</summary>

* add ux, a11y, i18n, security, deps types ([#959](https://github.com/rom-weaver/rom-weaver/issues/959)) ([2789bf5](https://github.com/rom-weaver/rom-weaver/commit/2789bf5235a99bff13b073200adb9edf82bbf4a7))
* **chd:** split long disc extract functions into helpers ([#895](https://github.com/rom-weaver/rom-weaver/issues/895)) ([b1e2375](https://github.com/rom-weaver/rom-weaver/commit/b1e237548ac06db8b1049225850cb46cc71aaf6f))
* **cli:** split command runners into named stages ([#903](https://github.com/rom-weaver/rom-weaver/issues/903)) ([a5be85d](https://github.com/rom-weaver/rom-weaver/commit/a5be85d1a576f11d93bf83f4ac2ccc1963f489da))
* **cli:** split patch apply runner into staged submodules ([#901](https://github.com/rom-weaver/rom-weaver/issues/901)) ([973088c](https://github.com/rom-weaver/rom-weaver/commit/973088ca132c109d5457f48d0c70e4e8ab9b3b9c))
* **containers:** share duplicated archive handler code ([#898](https://github.com/rom-weaver/rom-weaver/issues/898)) ([b686590](https://github.com/rom-weaver/rom-weaver/commit/b68659092be0fb2ccda2ea4160bca82aacc612ef))
* **containers:** split libarchive extract and create stages ([#894](https://github.com/rom-weaver/rom-weaver/issues/894)) ([b37fa08](https://github.com/rom-weaver/rom-weaver/commit/b37fa0821a657357692d9b306f45ea2fa9be1c5e))
* **deps-dev:** bump @types/node from 26.6.2 to 26.6.3 in /packages/rom-weaver-webapp in the other-webapp group ([#932](https://github.com/rom-weaver/rom-weaver/issues/932)) ([8a2f311](https://github.com/rom-weaver/rom-weaver/commit/8a2f311ae48a6ea34af542989b36655e4e889c8f))
* **deps-dev:** bump knip from 6.37.0 to 6.38.0 in /packages/rom-weaver-webapp in the linting group across 1 directory ([#921](https://github.com/rom-weaver/rom-weaver/issues/921)) ([fbd148e](https://github.com/rom-weaver/rom-weaver/commit/fbd148e141ed791ffeb9755e4168d63df4bcd10a))
* **deps-dev:** bump oxlint from 1.83.0 to 1.85.0 in the root-npm group ([#888](https://github.com/rom-weaver/rom-weaver/issues/888)) ([780549e](https://github.com/rom-weaver/rom-weaver/commit/780549e5f35d4de2f3941ddd2d8ba607a441be68))
* **deps-dev:** bump oxlint from 1.85.0 to 1.86.0 in the root-npm group ([#948](https://github.com/rom-weaver/rom-weaver/issues/948)) ([c2d67a1](https://github.com/rom-weaver/rom-weaver/commit/c2d67a133575d080f540e17a95cd6a6a5371e224))
* **deps-dev:** bump the build-toolchain group in /packages/rom-weaver-webapp with 4 updates ([#931](https://github.com/rom-weaver/rom-weaver/issues/931)) ([1755f81](https://github.com/rom-weaver/rom-weaver/commit/1755f812148856d8f102d0f9edb38399567054e6))
* **deps-dev:** bump the linting group in /packages/rom-weaver-webapp with 2 updates ([#889](https://github.com/rom-weaver/rom-weaver/issues/889)) ([e8c8208](https://github.com/rom-weaver/rom-weaver/commit/e8c8208553e58a9355ca4ff2c504013c6b771357))
* **deps-dev:** bump the linting group in /packages/rom-weaver-webapp with 2 updates ([#949](https://github.com/rom-weaver/rom-weaver/issues/949)) ([2fb695f](https://github.com/rom-weaver/rom-weaver/commit/2fb695f30f2c18a97052699661261efbeeb1455e))
* **deps-dev:** bump the other-webapp group in /packages/rom-weaver-webapp with 2 updates ([#890](https://github.com/rom-weaver/rom-weaver/issues/890)) ([fd5a7df](https://github.com/rom-weaver/rom-weaver/commit/fd5a7dff997021507cfd724ed2f62d6c3bc3ba83))
* **deps-dev:** bump the other-webapp group in /packages/rom-weaver-webapp with 2 updates ([#950](https://github.com/rom-weaver/rom-weaver/issues/950)) ([fcfa352](https://github.com/rom-weaver/rom-weaver/commit/fcfa3526f3f2513ff52193b961ed2fcbcb8913e6))
* **deps-dev:** bump vite from 8.3.0 to 8.3.1 in /packages/rom-weaver-webapp in the build-toolchain group ([#920](https://github.com/rom-weaver/rom-weaver/issues/920)) ([8a0ac8e](https://github.com/rom-weaver/rom-weaver/commit/8a0ac8e7667190a57d0a7c064d353efe1c08ed37))
* **deps:** bump brace-expansion in /packages/rom-weaver-webapp ([#953](https://github.com/rom-weaver/rom-weaver/issues/953)) ([d57c31a](https://github.com/rom-weaver/rom-weaver/commit/d57c31a614ef7d642855a9de30aff3750256ecd2))
* **deps:** bump cc from 1.4.7 to 1.5.1 in the rust-dependencies group ([#933](https://github.com/rom-weaver/rom-weaver/issues/933)) ([8babbf3](https://github.com/rom-weaver/rom-weaver/commit/8babbf3182d7babdd699439dd8d32d739957402a))
* **deps:** bump taiki-e/install-action from 2.87.17 to 2.87.18 in the actions group ([#891](https://github.com/rom-weaver/rom-weaver/issues/891)) ([f26c0cf](https://github.com/rom-weaver/rom-weaver/commit/f26c0cfd58b672cc20d6fa987f4adce79d7a870c))
* **deps:** bump taiki-e/install-action from 2.87.18 to 2.87.20 in the actions group ([#924](https://github.com/rom-weaver/rom-weaver/issues/924)) ([e204b76](https://github.com/rom-weaver/rom-weaver/commit/e204b761ca9639a032f46d784c2e82d313557f79))
* **deps:** bump taiki-e/install-action from 2.87.20 to 2.87.21 in the actions group ([#934](https://github.com/rom-weaver/rom-weaver/issues/934)) ([f65d9fd](https://github.com/rom-weaver/rom-weaver/commit/f65d9fddc11454ceb02809ed1a6dbe7b41b360ec))
* **deps:** bump taiki-e/install-action from 2.87.21 to 2.87.22 in the actions group ([#952](https://github.com/rom-weaver/rom-weaver/issues/952)) ([55c6a90](https://github.com/rom-weaver/rom-weaver/commit/55c6a9036f461232a216225be9268720ea60f6bd))
* **deps:** bump the other-webapp group in /packages/rom-weaver-webapp with 10 updates ([#923](https://github.com/rom-weaver/rom-weaver/issues/923)) ([663da9f](https://github.com/rom-weaver/rom-weaver/commit/663da9fc78a7d3bfbe2653f788703d3053962e54))
* **deps:** bump the rust-dependencies group with 4 updates ([#922](https://github.com/rom-weaver/rom-weaver/issues/922)) ([a232ffa](https://github.com/rom-weaver/rom-weaver/commit/a232ffada97729f0dd6155250dfdd619e2b1859c))
* **deps:** bump xxhash-rust from 0.8.18 to 0.8.19 in the rust-dependencies group ([#951](https://github.com/rom-weaver/rom-weaver/issues/951)) ([f0cf7eb](https://github.com/rom-weaver/rom-weaver/commit/f0cf7eb3229a688bd1652b050829cdfd5415a232))
* **identify:** share platform names ([#880](https://github.com/rom-weaver/rom-weaver/issues/880)) ([66cb135](https://github.com/rom-weaver/rom-weaver/commit/66cb135db9f7e6ef4b7f69d81f38e2fdba48b22a))
* **release:** accept manual main CI runs ([#962](https://github.com/rom-weaver/rom-weaver/issues/962)) ([ff6bfae](https://github.com/rom-weaver/rom-weaver/commit/ff6bfaefea5de7a3be6c13619112f497f936055a))
* **release:** wait for ready Create tutorial ([#964](https://github.com/rom-weaver/rom-weaver/issues/964)) ([08800c1](https://github.com/rom-weaver/rom-weaver/commit/08800c1bfb48e99bb9cacb1fc887b11c56be873d))
* **save:** share save loading and bsdiff range checks ([#897](https://github.com/rom-weaver/rom-weaver/issues/897)) ([25c03d8](https://github.com/rom-weaver/rom-weaver/commit/25c03d811495bdbf3d485ee868af1fa3caf75045))
* simplify workflow and build contracts ([#910](https://github.com/rom-weaver/rom-weaver/issues/910)) ([9efbca3](https://github.com/rom-weaver/rom-weaver/commit/9efbca39321a1e45f951a7bf8dc4c08250f760ff))
* **webapp:** remove dead design-system css rules ([#902](https://github.com/rom-weaver/rom-weaver/issues/902)) ([3fdf67f](https://github.com/rom-weaver/rom-weaver/commit/3fdf67f46dcba4b93524c9890639c7a02a842fe4))
* **webapp:** split apply workflow UI into modules ([#899](https://github.com/rom-weaver/rom-weaver/issues/899)) ([eaf74bf](https://github.com/rom-weaver/rom-weaver/commit/eaf74bf9b5098e5794af327feafce47537cf5a83))
* **webapp:** split shell and webapp root ([#893](https://github.com/rom-weaver/rom-weaver/issues/893)) ([103e92c](https://github.com/rom-weaver/rom-weaver/commit/103e92c04a8b7fb29098b90e1c060f1946199a84))
* **webapp:** split vite config into focused modules ([#892](https://github.com/rom-weaver/rom-weaver/issues/892)) ([820c2de](https://github.com/rom-weaver/rom-weaver/commit/820c2de7b226601f036dd06aee020febddbab0b0))
* **webapp:** split wasm command runtime by command ([#896](https://github.com/rom-weaver/rom-weaver/issues/896)) ([1903a7e](https://github.com/rom-weaver/rom-weaver/commit/1903a7efca39eac1ae3691bd2af86275890f5583))
</details>
</details>

## [0.17.0](https://github.com/rom-weaver/rom-weaver/compare/v0.16.1...v0.17.0) (2026-09-23)


### Features

* **webapp:** gate create cheat codes behind beta ([#884](https://github.com/rom-weaver/rom-weaver/issues/884)) ([873bbbd](https://github.com/rom-weaver/rom-weaver/commit/873bbbd379945d4a8f226d44f9da358c531f75d2))
* **webapp:** publish RFC 9727 API catalog ([#869](https://github.com/rom-weaver/rom-weaver/issues/869)) ([052edf1](https://github.com/rom-weaver/rom-weaver/commit/052edf18e2fdaf6e3f3e5aba6d6b4a6ab275e98a))


### Internal

* **deps-dev:** bump the other-webapp group in /packages/rom-weaver-webapp with 3 updates ([#873](https://github.com/rom-weaver/rom-weaver/issues/873)) ([a1cf70f](https://github.com/rom-weaver/rom-weaver/commit/a1cf70ff514d58e770e112d60daffa774a6f7d01))
* **deps-dev:** bump the root-npm group with 3 updates ([#881](https://github.com/rom-weaver/rom-weaver/issues/881)) ([d2d593d](https://github.com/rom-weaver/rom-weaver/commit/d2d593da7aacd8f0cdec18ccf14cf4bd36669d07))
* **deps:** bump cc from 1.4.6 to 1.4.7 in the rust-dependencies group ([#874](https://github.com/rom-weaver/rom-weaver/issues/874)) ([f6724b6](https://github.com/rom-weaver/rom-weaver/commit/f6724b66812d5a704e55c5ac1267506ac697fbed))
* **deps:** bump lzma-rust2 from 0.20.1 to 0.21.0 ([#875](https://github.com/rom-weaver/rom-weaver/issues/875)) ([180f446](https://github.com/rom-weaver/rom-weaver/commit/180f446fea41b84278bde41e45f03971a875b2ac))
* **deps:** bump rand from 0.10.2 to 0.10.3 in the rust-dependencies group ([#882](https://github.com/rom-weaver/rom-weaver/issues/882)) ([7b0fb15](https://github.com/rom-weaver/rom-weaver/commit/7b0fb15823b339c55b5576eeb580cd18531da4e0))
* **deps:** bump taiki-e/install-action from 2.87.15 to 2.87.16 in the actions group ([#876](https://github.com/rom-weaver/rom-weaver/issues/876)) ([149a4a2](https://github.com/rom-weaver/rom-weaver/commit/149a4a29691e4dc39d882497c99af4afc3dfc835))
* **deps:** bump taiki-e/install-action from 2.87.16 to 2.87.17 in the actions group ([#883](https://github.com/rom-weaver/rom-weaver/issues/883)) ([05a2413](https://github.com/rom-weaver/rom-weaver/commit/05a2413c5c7c923c6964ce100e1ebbb75ffa409c))

## [0.16.1](https://github.com/rom-weaver/rom-weaver/compare/v0.16.0...v0.16.1) (2026-09-22)

### Highlights

* Keep the active guide target stable during background updates, so guide highlights do not blink ([#867](https://github.com/rom-weaver/rom-weaver/issues/867)) ([#866](https://github.com/rom-weaver/rom-weaver/issues/866))
* Show the full home bundle flow from CHD extraction through patching and recompression ([#865](https://github.com/rom-weaver/rom-weaver/issues/865))
* Keep completed workflows focused by removing unrelated result links ([#857](https://github.com/rom-weaver/rom-weaver/issues/857))
* Add spacing below the iOS status area in standalone PWA views ([#858](https://github.com/rom-weaver/rom-weaver/issues/858))

<details>
<summary>All changes</summary>

### Features

* **webapp:** serve curl installer ([#831](https://github.com/rom-weaver/rom-weaver/issues/831)) ([e566403](https://github.com/rom-weaver/rom-weaver/commit/e566403737156f862362418ae0c0eec39e175118))

### Bug Fixes

* **docs:** negotiate Markdown responses ([#868](https://github.com/rom-weaver/rom-weaver/issues/868)) ([552ab74](https://github.com/rom-weaver/rom-weaver/commit/552ab747da9501557f41f33d1bf36784be994945))
* **webapp:** clarify home bundle flow ([#865](https://github.com/rom-weaver/rom-weaver/issues/865)) ([3fe593e](https://github.com/rom-weaver/rom-weaver/commit/3fe593e59c1cd39c6ac3e68a126f21db9226662c))
* **webapp:** clear PWA status area ([#858](https://github.com/rom-weaver/rom-weaver/issues/858)) ([f58fa1c](https://github.com/rom-weaver/rom-weaver/commit/f58fa1ce1860487d72b953077d68a779895bb907))
* **webapp:** preserve guide across rerenders ([#867](https://github.com/rom-weaver/rom-weaver/issues/867)) ([67c9896](https://github.com/rom-weaver/rom-weaver/commit/67c9896f2be788c249e38aadd4409132aa3da84f))
* **webapp:** remove result tool links ([#857](https://github.com/rom-weaver/rom-weaver/issues/857)) ([138627a](https://github.com/rom-weaver/rom-weaver/commit/138627ad9c0c47d5456287562295a2510e02ac19))
* **webapp:** stop guide highlight blinking ([#866](https://github.com/rom-weaver/rom-weaver/issues/866)) ([31d3849](https://github.com/rom-weaver/rom-weaver/commit/31d3849612ce3afc88140e4b22f5f72796b4e73b))

### Reverts

* remove Cloudflare Markdown negotiation ([#871](https://github.com/rom-weaver/rom-weaver/issues/871)) ([40e445f](https://github.com/rom-weaver/rom-weaver/commit/40e445f861996900547be38df66cc8b8128a6940))

### Documentation

* **vendor:** update nod provenance ([#870](https://github.com/rom-weaver/rom-weaver/issues/870)) ([69a8793](https://github.com/rom-weaver/rom-weaver/commit/69a87935e55a2c2d8f659f8f017a068608b8746e))

<details>
<summary>Internal</summary>

* **deps-dev:** bump the build-toolchain group in /packages/rom-weaver-webapp with 4 updates ([#861](https://github.com/rom-weaver/rom-weaver/issues/861)) ([e528785](https://github.com/rom-weaver/rom-weaver/commit/e5287852cc6f048d553960e77edd86f2b2f1f9a7))
* **deps-dev:** bump the linting group in /packages/rom-weaver-webapp with 2 updates ([#862](https://github.com/rom-weaver/rom-weaver/issues/862)) ([33f7963](https://github.com/rom-weaver/rom-weaver/commit/33f7963a80ecb8f56768ffdffdbda602a8fd7a92))
* **deps:** bump taiki-e/install-action from 2.87.13 to 2.87.15 in the actions group ([#864](https://github.com/rom-weaver/rom-weaver/issues/864)) ([fd6cdce](https://github.com/rom-weaver/rom-weaver/commit/fd6cdce79073dcc3d795ab2eebb63d78bbf5be27))
* **deps:** bump the other-webapp group in /packages/rom-weaver-webapp with 5 updates ([#863](https://github.com/rom-weaver/rom-weaver/issues/863)) ([1665d69](https://github.com/rom-weaver/rom-weaver/commit/1665d69b1c9d371d71235b8a6d6f40057dd4ae6c))
</details>
</details>

## [0.16.0](https://github.com/rom-weaver/rom-weaver/compare/v0.15.1...v0.16.0) (2026-09-20)

### Highlights

* Update CLI scripts to read requested results from stdout and use `--jsonl` for event streams; J2ME, Palm OS, Symbian, PSID, DOS, ScummVM, and fantasy-console identify catalogs are no longer available ([#796](https://github.com/rom-weaver/rom-weaver/issues/796)) ([#770](https://github.com/rom-weaver/rom-weaver/issues/770))
* Enable the Beta tools flag in Settings to edit supported Pokémon Generation III saves and use cheats in the browser, or use both features from the CLI ([#577](https://github.com/rom-weaver/rom-weaver/issues/577)) ([#578](https://github.com/rom-weaver/rom-weaver/issues/578)) ([#683](https://github.com/rom-weaver/rom-weaver/issues/683)) ([#698](https://github.com/rom-weaver/rom-weaver/issues/698)) ([#699](https://github.com/rom-weaver/rom-weaver/issues/699))
* Find ROMs by game name or checksum with live fuzzy search across platforms, then carry the selected release into Apply ([#711](https://github.com/rom-weaver/rom-weaver/issues/711)) ([#742](https://github.com/rom-weaver/rom-weaver/issues/742)) ([#747](https://github.com/rom-weaver/rom-weaver/issues/747)) ([#754](https://github.com/rom-weaver/rom-weaver/issues/754)) ([#854](https://github.com/rom-weaver/rom-weaver/issues/854))
* Navigate a refreshed interface with unified tools, a docked mobile Find action, floating mobile docs contents, and adaptive square logos and icons ([#634](https://github.com/rom-weaver/rom-weaver/issues/634)) ([#710](https://github.com/rom-weaver/rom-weaver/issues/710)) ([#771](https://github.com/rom-weaver/rom-weaver/issues/771)) ([#843](https://github.com/rom-weaver/rom-weaver/issues/843)) ([#851](https://github.com/rom-weaver/rom-weaver/issues/851)) ([#852](https://github.com/rom-weaver/rom-weaver/issues/852))
* Build safer CLI pipelines with positional inputs, binary stdin and stdout, dry runs, and local identify-data installation ([#744](https://github.com/rom-weaver/rom-weaver/issues/744)) ([#746](https://github.com/rom-weaver/rom-weaver/issues/746)) ([#753](https://github.com/rom-weaver/rom-weaver/issues/753)) ([#704](https://github.com/rom-weaver/rom-weaver/issues/704)) ([#775](https://github.com/rom-weaver/rom-weaver/issues/775))
* Create bundles whose optional patches and multi-track changes preserve the correct cumulative target chain ([#539](https://github.com/rom-weaver/rom-weaver/issues/539))

### ⚠ BREAKING CHANGES

* **cli:** make output script-friendly ([#796](https://github.com/rom-weaver/rom-weaver/issues/796))
* **identify:** trim catalogs and reuse CI builds ([#770](https://github.com/rom-weaver/rom-weaver/issues/770))

<details>
<summary>All changes</summary>

### Features

* **bundle:** preserve cumulative target chains ([#539](https://github.com/rom-weaver/rom-weaver/issues/539)) ([e825e91](https://github.com/rom-weaver/rom-weaver/commit/e825e9153878b9374ee1120fa9e56e91859ceca5))
* **cheats:** add a baked cheat database ([#577](https://github.com/rom-weaver/rom-weaver/issues/577)) ([ab2767a](https://github.com/rom-weaver/rom-weaver/commit/ab2767ade068f61192fcf62b1fdfded4a3668b1b))
* **cli:** add dry runs and clearer output ([#704](https://github.com/rom-weaver/rom-weaver/issues/704)) ([18c0563](https://github.com/rom-weaver/rom-weaver/commit/18c0563678742d351b89db4c659f5f57a250302c))
* **cli:** improve command-line usability and safety ([#744](https://github.com/rom-weaver/rom-weaver/issues/744)) ([06928f0](https://github.com/rom-weaver/rom-weaver/commit/06928f02a956e4efb165977e6b9f9562ec1571a0))
* **cli:** install identify data from a local archive, and document the setup step ([#775](https://github.com/rom-weaver/rom-weaver/issues/775)) ([a454085](https://github.com/rom-weaver/rom-weaver/commit/a454085e7e995a86ecd436df8e01a5c1cd6bd7d6))
* **cli:** make output script-friendly ([#796](https://github.com/rom-weaver/rom-weaver/issues/796)) ([98f9612](https://github.com/rom-weaver/rom-weaver/commit/98f961271b49c65fca33c2fdd09487cb9c59f4fc))
* **cli:** pipe single-file binary outputs ([#753](https://github.com/rom-weaver/rom-weaver/issues/753)) ([e0483d4](https://github.com/rom-weaver/rom-weaver/commit/e0483d4d46bbe3a193ae26d449c119ea74737a67))
* **cli:** suggest the closest format name on a typo ([#767](https://github.com/rom-weaver/rom-weaver/issues/767)) ([ec18a65](https://github.com/rom-weaver/rom-weaver/commit/ec18a651f6b1a2f64491f325cffab2cf1ce06331))
* **cli:** support binary archive pipelines ([#746](https://github.com/rom-weaver/rom-weaver/issues/746)) ([541c988](https://github.com/rom-weaver/rom-weaver/commit/541c98885d4eb3f7f1fc3668fd6b6f538787aca1))
* **cli:** use the cheat database from the native CLI ([#698](https://github.com/rom-weaver/rom-weaver/issues/698)) ([027e716](https://github.com/rom-weaver/rom-weaver/commit/027e71640eb1ba4eec3d493ed83ad16109535ff3))
* **identify:** decode dump tags on release rows ([3e5e6fd](https://github.com/rom-weaver/rom-weaver/commit/3e5e6fd5a6b6a4532bfc4afc2a33a2f189de6d5a))
* **identify:** find a game by name, not only by checksum ([#711](https://github.com/rom-weaver/rom-weaver/issues/711)) ([f613c4e](https://github.com/rom-weaver/rom-weaver/commit/f613c4e31207c8572c025cad6243577b46e3de50))
* **identify:** keep the search usable on a phone ([#763](https://github.com/rom-weaver/rom-weaver/issues/763)) ([3e5e6fd](https://github.com/rom-weaver/rom-weaver/commit/3e5e6fd5a6b6a4532bfc4afc2a33a2f189de6d5a))
* **identify:** score fuzzy name searches in Rust and WASM ([#747](https://github.com/rom-weaver/rom-weaver/issues/747)) ([84e1c0b](https://github.com/rom-weaver/rom-weaver/commit/84e1c0b6a1d4c4d4d1af723f2174fa6db96c35fc))
* **identify:** search names and systems live ([#754](https://github.com/rom-weaver/rom-weaver/issues/754)) ([c768d9a](https://github.com/rom-weaver/rom-weaver/commit/c768d9a19497a8832c096a1c240bcbd86b5282d7))
* **identify:** show platform shorthand and exclude patched ROMs ([#824](https://github.com/rom-weaver/rom-weaver/issues/824)) ([42c4365](https://github.com/rom-weaver/rom-weaver/commit/42c4365ac12e7ccfaa5f18c2a24a0032c76135a2))
* **identify:** support console platform aliases ([#820](https://github.com/rom-weaver/rom-weaver/issues/820)) ([612ec25](https://github.com/rom-weaver/rom-weaver/commit/612ec25c2bf90e32718397805f081256a333714f))
* **identify:** trim catalogs and reuse CI builds ([#770](https://github.com/rom-weaver/rom-weaver/issues/770)) ([ddc54e0](https://github.com/rom-weaver/rom-weaver/commit/ddc54e01cec2e33f411b655bfef19be6302052ac))
* **identify:** unify names and improve match ranking ([#769](https://github.com/rom-weaver/rom-weaver/issues/769)) ([ed20d05](https://github.com/rom-weaver/rom-weaver/commit/ed20d05dbf788414ab30563554f84b5be5d6ca08))
* **release:** head each release with hand-written highlights ([#719](https://github.com/rom-weaver/rom-weaver/issues/719)) ([94c21d4](https://github.com/rom-weaver/rom-weaver/commit/94c21d48f1231dd9e9ab8db2669c654587e53c6c))
* **save:** add game save editor ([#578](https://github.com/rom-weaver/rom-weaver/issues/578)) ([9c9efd7](https://github.com/rom-weaver/rom-weaver/commit/9c9efd79bf56eb66f0285821db0bbff1c46b164e))
* **webapp:** add bundle workflow mode ([#816](https://github.com/rom-weaver/rom-weaver/issues/816)) ([a4f3b24](https://github.com/rom-weaver/rom-weaver/commit/a4f3b24d0c3af66892a0882c59a704c9816166c0))
* **webapp:** add code copy controls ([#847](https://github.com/rom-weaver/rom-weaver/issues/847)) ([65de7ac](https://github.com/rom-weaver/rom-weaver/commit/65de7ac3b69f8d381ac15ec4c382f0061dbb4007))
* **webapp:** add related-link strips to workflow results and docs ([#636](https://github.com/rom-weaver/rom-weaver/issues/636)) ([86b27df](https://github.com/rom-weaver/rom-weaver/commit/86b27dff281878bb2f89227b357f0b9ea49b2568))
* **webapp:** add square adaptive icons ([#843](https://github.com/rom-weaver/rom-weaver/issues/843)) ([077ccc5](https://github.com/rom-weaver/rom-weaver/commit/077ccc5e94ebd9ca18a4d608ca5da87879aa154b))
* **webapp:** add the game save editor with a workflow-style UI ([#683](https://github.com/rom-weaver/rom-weaver/issues/683)) ([35ea821](https://github.com/rom-weaver/rom-weaver/commit/35ea821925def1089bbc58363b60413d71a41afa))
* **webapp:** centralize brand mark assets ([#837](https://github.com/rom-weaver/rom-weaver/issues/837)) ([45a94b4](https://github.com/rom-weaver/rom-weaver/commit/45a94b4141437b88499df736bdf8b2b6d60465a6))
* **webapp:** clarify and localize workflows ([#688](https://github.com/rom-weaver/rom-weaver/issues/688)) ([b56caaa](https://github.com/rom-weaver/rom-weaver/commit/b56caaa2a64a0ced60347d1330b69e89ffdd6383))
* **webapp:** clarify hero copy and workflow choices ([#684](https://github.com/rom-weaver/rom-weaver/issues/684)) ([9ee0f81](https://github.com/rom-weaver/rom-weaver/commit/9ee0f813582922934b7bac8820a730bbf281e4b1))
* **webapp:** clarify tool navigation ([#710](https://github.com/rom-weaver/rom-weaver/issues/710)) ([f8fc199](https://github.com/rom-weaver/rom-weaver/commit/f8fc199279899aab65d225ab347df7087f06c24b))
* **webapp:** create a patch from cheat codes and save the apply stack as a patch ([#699](https://github.com/rom-weaver/rom-weaver/issues/699)) ([16a1b9a](https://github.com/rom-weaver/rom-weaver/commit/16a1b9a3a09a4f5038cc1b0608319832915c89be))
* **webapp:** dock mobile find ([#852](https://github.com/rom-weaver/rom-weaver/issues/852)) ([4a1322a](https://github.com/rom-weaver/rom-weaver/commit/4a1322a357948edf2a32927ab285fc39679b8f35))
* **webapp:** float mobile docs contents ([#851](https://github.com/rom-weaver/rom-weaver/issues/851)) ([9802621](https://github.com/rom-weaver/rom-weaver/commit/980262103024d2ac5daddb9a09d525ae9d029340))
* **webapp:** improve search and LLM discovery ([#756](https://github.com/rom-weaver/rom-weaver/issues/756)) ([fad5f3a](https://github.com/rom-weaver/rom-weaver/commit/fad5f3aca38e0900eca5931982fd811e5697ea35))
* **webapp:** keep nav labels and move destinations into More ([#736](https://github.com/rom-weaver/rom-weaver/issues/736)) ([269a861](https://github.com/rom-weaver/rom-weaver/commit/269a86175e88f69396188d77fb611fddaebc7c5b))
* **webapp:** keep the checksum search in 0x02 without a ROM ([#707](https://github.com/rom-weaver/rom-weaver/issues/707)) ([9ff3d9b](https://github.com/rom-weaver/rom-weaver/commit/9ff3d9bf29d9f8fa86cecc7f48eb3c15cc3589d6))
* **webapp:** make the cheats step wait for a ROM and match its siblings ([#737](https://github.com/rom-weaver/rom-weaver/issues/737)) ([a17a3db](https://github.com/rom-weaver/rom-weaver/commit/a17a3db62efc5787a20ec30fee3e92877940136f))
* **webapp:** move cheats into patches ([#817](https://github.com/rom-weaver/rom-weaver/issues/817)) ([15666c8](https://github.com/rom-weaver/rom-weaver/commit/15666c8c1f54354f1f1b90f263d9a251738b1451))
* **webapp:** move desktop Find to the actions cluster with a / key ([#772](https://github.com/rom-weaver/rom-weaver/issues/772)) ([dbb5a36](https://github.com/rom-weaver/rom-weaver/commit/dbb5a3603e2d748d1b7b25425ce9f257e6872c24))
* **webapp:** move identify out of beta ([#822](https://github.com/rom-weaver/rom-weaver/issues/822)) ([9b220b7](https://github.com/rom-weaver/rom-weaver/commit/9b220b7f0c9456dc678e6946df09f30941087837))
* **webapp:** one box to identify a ROM by checksum or game name ([#742](https://github.com/rom-weaver/rom-weaver/issues/742)) ([2baacb9](https://github.com/rom-weaver/rom-weaver/commit/2baacb9e2c772f68d0d49ec7934a697a095f5bad))
* **webapp:** organize navigation and offline status ([#798](https://github.com/rom-weaver/rom-weaver/issues/798)) ([f002ef9](https://github.com/rom-weaver/rom-weaver/commit/f002ef96035cd30c4e1e95053006da769b2f3f21))
* **webapp:** play CHD discs on the Test page ([#709](https://github.com/rom-weaver/rom-weaver/issues/709)) ([6b63e9c](https://github.com/rom-weaver/rom-weaver/commit/6b63e9c37f4edb5eb074dae9164c58f72ecfc00d))
* **webapp:** refresh branding and live accent favicon ([#771](https://github.com/rom-weaver/rom-weaver/issues/771)) ([910ce17](https://github.com/rom-weaver/rom-weaver/commit/910ce17a79079598095a6e4d540f50483ce04d3b))
* **webapp:** rename patch workflows ([#833](https://github.com/rom-weaver/rom-weaver/issues/833)) ([0f2573b](https://github.com/rom-weaver/rom-weaver/commit/0f2573b4385fcb7693cb751f55a8bc99327c8593))
* **webapp:** restore hero motion and search ([#708](https://github.com/rom-weaver/rom-weaver/issues/708)) ([1d3e836](https://github.com/rom-weaver/rom-weaver/commit/1d3e8367443b5cbf6831ff1d917d0a71eadb1d2d))
* **webapp:** resume offline downloads ([#780](https://github.com/rom-weaver/rom-weaver/issues/780)) ([ba1d170](https://github.com/rom-weaver/rom-weaver/commit/ba1d170e838342da1864a124d0ca5538101beb32))
* **webapp:** rework cheat selection into cards with add dialog ([#606](https://github.com/rom-weaver/rom-weaver/issues/606)) ([4fb3163](https://github.com/rom-weaver/rom-weaver/commit/4fb31636c4d43043168a118fccfc5ee85a6753e7))
* **webapp:** search identify data in find ([#854](https://github.com/rom-weaver/rom-weaver/issues/854)) ([28aa73c](https://github.com/rom-weaver/rom-weaver/commit/28aa73c8776631c7a0252e68c5c2fd7189d3da7f))
* **webapp:** simplify and theme the cartridge logo ([#675](https://github.com/rom-weaver/rom-weaver/issues/675)) ([7a1bd08](https://github.com/rom-weaver/rom-weaver/commit/7a1bd08d446579072195e38da68769b3838d5a36))
* **webapp:** simplify the home page ([#830](https://github.com/rom-weaver/rom-weaver/issues/830)) ([a6a2c07](https://github.com/rom-weaver/rom-weaver/commit/a6a2c0776f620f5fe997ac855a11265b06081446))
* **webapp:** simplify workflow heroes and help ([#808](https://github.com/rom-weaver/rom-weaver/issues/808)) ([9885a28](https://github.com/rom-weaver/rom-weaver/commit/9885a2824aa227138a6d5fc4ffbc7037f3f9910e))
* **webapp:** split the changelog into its own What's new route ([#637](https://github.com/rom-weaver/rom-weaver/issues/637)) ([0f51424](https://github.com/rom-weaver/rom-weaver/commit/0f51424dc1ca46225dc40874731b7f27cf159a28))
* **webapp:** start the hero loom from the prerendered shell ([#776](https://github.com/rom-weaver/rom-weaver/issues/776)) ([860da01](https://github.com/rom-weaver/rom-weaver/commit/860da01d23a2b967e2303da288ec5c8ae4eb0895))
* **webapp:** unify docs navigation and search ([#832](https://github.com/rom-weaver/rom-weaver/issues/832)) ([7b996ee](https://github.com/rom-weaver/rom-weaver/commit/7b996ee29c21b470b14599c15dab8ca238d6dc5f))
* **webapp:** unify the nav and add Find ([#634](https://github.com/rom-weaver/rom-weaver/issues/634)) ([464ec86](https://github.com/rom-weaver/rom-weaver/commit/464ec867f1410aa2f603339d9a0f0de969ebcf85))

### Bug Fixes

* align home content with navigation ([#794](https://github.com/rom-weaver/rom-weaver/issues/794)) ([6f6633f](https://github.com/rom-weaver/rom-weaver/commit/6f6633f1df655cea4740b7861dc7b883f8f3dea6))
* **ci:** drop cargo publish packaging trees before caching ([#706](https://github.com/rom-weaver/rom-weaver/issues/706)) ([ecd8d5e](https://github.com/rom-weaver/rom-weaver/commit/ecd8d5ee067130650c03301291e0ea3db9492e7a))
* **ci:** hash the docs zip for the scoop manifest ([#705](https://github.com/rom-weaver/rom-weaver/issues/705)) ([a9796dc](https://github.com/rom-weaver/rom-weaver/commit/a9796dcc45042f9723a3892da59c3f60988d1e8d))
* **ci:** reuse builds and gate Windows regressions ([#752](https://github.com/rom-weaver/rom-weaver/issues/752)) ([19624be](https://github.com/rom-weaver/rom-weaver/commit/19624bea983bf9728e3b9ff3a999e4871bdf817e))
* **ci:** tolerate Lighthouse TBT variance ([#773](https://github.com/rom-weaver/rom-weaver/issues/773)) ([30366b8](https://github.com/rom-weaver/rom-weaver/commit/30366b8a5490ede71d68c4bad5f0de47d06b7cd1))
* **cli:** apply cheat codes after the explicit patches ([#686](https://github.com/rom-weaver/rom-weaver/issues/686)) ([d016407](https://github.com/rom-weaver/rom-weaver/commit/d0164071b8f84a3f36da4553cbac2f7cbd1a07ab))
* **cli:** polish output and diagnostics ([#786](https://github.com/rom-weaver/rom-weaver/issues/786)) ([8496e42](https://github.com/rom-weaver/rom-weaver/commit/8496e42ce85a7644b7f863ceb2ab8135c7c5277d))
* **cli:** preserve identify input paths ([#751](https://github.com/rom-weaver/rom-weaver/issues/751)) ([7ff22ae](https://github.com/rom-weaver/rom-weaver/commit/7ff22aeadd2a4af54b6c70acd0b21d41dd12cb46))
* **docker:** include bundle schema ([#856](https://github.com/rom-weaver/rom-weaver/issues/856)) ([d38667f](https://github.com/rom-weaver/rom-weaver/commit/d38667f971f59d9c576fdf0b74d7f359a6baeb3f))
* **identify:** exclude named hack variants ([#829](https://github.com/rom-weaver/rom-weaver/issues/829)) ([c90b43c](https://github.com/rom-weaver/rom-weaver/commit/c90b43c2d740c320daff06d9551ff3b7cbb7b686))
* stop mobile more menu items from moving ([#785](https://github.com/rom-weaver/rom-weaver/issues/785)) ([b4d8132](https://github.com/rom-weaver/rom-weaver/commit/b4d81321d0e22b26dc1fc185f383c7bfb3e68e69))
* use canonical apply route ([#801](https://github.com/rom-weaver/rom-weaver/issues/801)) ([529a52b](https://github.com/rom-weaver/rom-weaver/commit/529a52b802cf22f40ee4e31ce381d6b4b42e7cd5))
* **webapp:** align accent themes and enlarge favicons ([#815](https://github.com/rom-weaver/rom-weaver/issues/815)) ([23548dd](https://github.com/rom-weaver/rom-weaver/commit/23548ddfbc8a606dfe6c43c812543850eee4cd50))
* **webapp:** align mobile hero heights ([#836](https://github.com/rom-weaver/rom-weaver/issues/836)) ([4073f02](https://github.com/rom-weaver/rom-weaver/commit/4073f027dc1c0d631d15d87cc4718cd67d0b9874))
* **webapp:** align theme wipes with controls ([#819](https://github.com/rom-weaver/rom-weaver/issues/819)) ([a1cdb1a](https://github.com/rom-weaver/rom-weaver/commit/a1cdb1a2e37759e8240945773cc647cf09b3f920))
* **webapp:** animate appearance wipes from pointer ([#818](https://github.com/rom-weaver/rom-weaver/issues/818)) ([b84152b](https://github.com/rom-weaver/rom-weaver/commit/b84152bd66c71e2c3657677cad796e79d9f22ee6))
* **webapp:** avoid same-commit update link ([#806](https://github.com/rom-weaver/rom-weaver/issues/806)) ([ff2ae18](https://github.com/rom-weaver/rom-weaver/commit/ff2ae18d1ac75df19f5c708c9c327836297d6da3))
* **webapp:** bound docs content width ([#841](https://github.com/rom-weaver/rom-weaver/issues/841)) ([1cb34ec](https://github.com/rom-weaver/rom-weaver/commit/1cb34ec6a69a981cdc1dc4dcb194a1442ecae414))
* **webapp:** center desktop nav on the masthead ([#741](https://github.com/rom-weaver/rom-weaver/issues/741)) ([3a1cfb9](https://github.com/rom-weaver/rom-weaver/commit/3a1cfb92ec58250fbc60b5d0aacaa76527102e40))
* **webapp:** content-address the identify manifests ([#762](https://github.com/rom-weaver/rom-weaver/issues/762)) ([364089c](https://github.com/rom-weaver/rom-weaver/commit/364089c6b36ac6706704246aa440c9c2e07b632b))
* **webapp:** declutter apply header ([#821](https://github.com/rom-weaver/rom-weaver/issues/821)) ([997be3b](https://github.com/rom-weaver/rom-weaver/commit/997be3b82f2e2ac9b69ad60ea04f493983a7b9f3))
* **webapp:** expand mobile find results ([#783](https://github.com/rom-weaver/rom-weaver/issues/783)) ([b840e50](https://github.com/rom-weaver/rom-weaver/commit/b840e50b82098b5893d28099e39c9a40df8ae75a))
* **webapp:** generate the social preview instead of copying it ([#787](https://github.com/rom-weaver/rom-weaver/issues/787)) ([85fa309](https://github.com/rom-weaver/rom-weaver/commit/85fa309d55d107abeecce98ef52b155a4187b580))
* **webapp:** label ROM header variants ([#823](https://github.com/rom-weaver/rom-weaver/issues/823)) ([17ac0ef](https://github.com/rom-weaver/rom-weaver/commit/17ac0eff392c39e512a15d8d8fc3136a6934e3d0))
* **webapp:** link legal pages in footer ([#845](https://github.com/rom-weaver/rom-weaver/issues/845)) ([8661478](https://github.com/rom-weaver/rom-weaver/commit/8661478b9ca487c59b815e549b6ad508ed7c3f9c))
* **webapp:** match file drop zones to hero styles ([#846](https://github.com/rom-weaver/rom-weaver/issues/846)) ([12fde3b](https://github.com/rom-weaver/rom-weaver/commit/12fde3b47acfc4543af59eac9460c93ea0b5701d))
* **webapp:** open status dialog ([#774](https://github.com/rom-weaver/rom-weaver/issues/774)) ([f55fd2f](https://github.com/rom-weaver/rom-weaver/commit/f55fd2f2ea28a0d5735dddee4999a8e3db3ab1ca))
* **webapp:** prerender every workflow route ([#814](https://github.com/rom-weaver/rom-weaver/issues/814)) ([6474b22](https://github.com/rom-weaver/rom-weaver/commit/6474b226a2e19afd52d06e6a8f679f34804ebdbb))
* **webapp:** prevent shell flash on hydration ([#739](https://github.com/rom-weaver/rom-weaver/issues/739)) ([668442f](https://github.com/rom-weaver/rom-weaver/commit/668442f5ceaa44265203c739e45b1317857b3164))
* **webapp:** read the 404 page app base from its base tag ([#743](https://github.com/rom-weaver/rom-weaver/issues/743)) ([cbd387a](https://github.com/rom-weaver/rom-weaver/commit/cbd387a0d8d0b439654259934546fe0a8ac9b8a1))
* **webapp:** refine identify search choices ([#838](https://github.com/rom-weaver/rom-weaver/issues/838)) ([b17fca5](https://github.com/rom-weaver/rom-weaver/commit/b17fca567eb9bfeeed5ceb8fc32f2d07761d1951))
* **webapp:** remove offline URL previews ([#812](https://github.com/rom-weaver/rom-weaver/issues/812)) ([579288c](https://github.com/rom-weaver/rom-weaver/commit/579288c3ce2778791e905f8706cebc983c3e1609))
* **webapp:** restore the patch actions menu ([#795](https://github.com/rom-weaver/rom-weaver/issues/795)) ([2c955c2](https://github.com/rom-weaver/rom-weaver/commit/2c955c270aa6c3a1f7c57281fcf480bf10cf794a))
* **webapp:** restore the v0.15.1 phone chip seam ([#713](https://github.com/rom-weaver/rom-weaver/issues/713)) ([791a187](https://github.com/rom-weaver/rom-weaver/commit/791a187108441ade940c005d011d52992712a0d7))
* **webapp:** shorten bundle nav label ([#840](https://github.com/rom-weaver/rom-weaver/issues/840)) ([5146fbc](https://github.com/rom-weaver/rom-weaver/commit/5146fbccd903cc454dad951a55c39d2e00ac022d))
* **webapp:** shorten patch verification status ([#839](https://github.com/rom-weaver/rom-weaver/issues/839)) ([ff25658](https://github.com/rom-weaver/rom-weaver/commit/ff25658ba5ffd8ba45eef1cc0154d5800c71c8fd))
* **webapp:** show Find result titles and widen the desktop palette ([#738](https://github.com/rom-weaver/rom-weaver/issues/738)) ([d3babf2](https://github.com/rom-weaver/rom-weaver/commit/d3babf2ee4d95971918e23536a0d54c5a4a06577))
* **webapp:** shrink settings accent swatches ([#811](https://github.com/rom-weaver/rom-weaver/issues/811)) ([b5e7e45](https://github.com/rom-weaver/rom-weaver/commit/b5e7e4548441fcef8fe9b16f263ee7c41d48e1db))
* **webapp:** size mobile accent dot ([#850](https://github.com/rom-weaver/rom-weaver/issues/850)) ([432e032](https://github.com/rom-weaver/rom-weaver/commit/432e03271938a24cf5ee45f0cd2c95f1f41d2977))
* **webapp:** tidy status dialog ([#848](https://github.com/rom-weaver/rom-weaver/issues/848)) ([9bc743c](https://github.com/rom-weaver/rom-weaver/commit/9bc743c6f79006ee6c367274db51eb6f36481131))
* **webapp:** tune header status spacing ([#809](https://github.com/rom-weaver/rom-weaver/issues/809)) ([8a321aa](https://github.com/rom-weaver/rom-weaver/commit/8a321aa9b7e3410e9dda986d715799929b841791))
* **webapp:** use compression for bundles ([#813](https://github.com/rom-weaver/rom-weaver/issues/813)) ([1ddcc86](https://github.com/rom-weaver/rom-weaver/commit/1ddcc86be9c60982fc2c982fae9b84b5c1bd0c4f))

### Performance Improvements

* **cheats:** derive cheat record fields on load ([#740](https://github.com/rom-weaver/rom-weaver/issues/740)) ([b15376a](https://github.com/rom-weaver/rom-weaver/commit/b15376a0bceb6f9f4cbbc88deb3affddd52d31bc))
* **ci:** restore cached identify packs before Lighthouse ([#733](https://github.com/rom-weaver/rom-weaver/issues/733)) ([d400904](https://github.com/rom-weaver/rom-weaver/commit/d400904abd301875fce12a97a638e9ea8b7e961a))
* **webapp:** load non-English catalogs on demand ([#715](https://github.com/rom-weaver/rom-weaver/issues/715)) ([4b7b459](https://github.com/rom-weaver/rom-weaver/commit/4b7b4591078eb1d78157c35ee1da79291aad62e2))

### Reverts

* **ci:** gate asset sizes on absolute budgets again ([#734](https://github.com/rom-weaver/rom-weaver/issues/734)) ([72d8c18](https://github.com/rom-weaver/rom-weaver/commit/72d8c18f8bf0108afa20ad6bf6b1b055a32b79bc))

### Documentation

* align guides and comments with Diataxis ([#720](https://github.com/rom-weaver/rom-weaver/issues/720)) ([03606b0](https://github.com/rom-weaver/rom-weaver/commit/03606b0113a92386858f30346267ba1ca9e4d079))
* align toolkit descriptions with banners ([#849](https://github.com/rom-weaver/rom-weaver/issues/849)) ([eb39dcc](https://github.com/rom-weaver/rom-weaver/commit/eb39dcc21eda94323db2a8fadc06bd40617f4994))
* correct guides and code comments ([#782](https://github.com/rom-weaver/rom-weaver/issues/782)) ([b367f0d](https://github.com/rom-weaver/rom-weaver/commit/b367f0de28ea14907b4edfba2a86566923919945))
* refresh project branding and descriptions ([#807](https://github.com/rom-weaver/rom-weaver/issues/807)) ([9d89116](https://github.com/rom-weaver/rom-weaver/commit/9d8911636e21f81461a792ce9428b2fe52b966ed))
* remove the CLI usability audit report ([#750](https://github.com/rom-weaver/rom-weaver/issues/750)) ([b19b30e](https://github.com/rom-weaver/rom-weaver/commit/b19b30e7406ce3ce51848e13d4816a8d77b6f9d8))
* use canonical GitHub conduct link ([#810](https://github.com/rom-weaver/rom-weaver/issues/810)) ([9fe30ab](https://github.com/rom-weaver/rom-weaver/commit/9fe30ab8c20603c946dc60f580db1f04cc83ece3))

### Styles

* **webapp:** align landing copy ([#853](https://github.com/rom-weaver/rom-weaver/issues/853)) ([a03725a](https://github.com/rom-weaver/rom-weaver/commit/a03725a24af5d222d3a9a4dd21a0c5654bde956a))
* **webapp:** refresh social banners ([#834](https://github.com/rom-weaver/rom-weaver/issues/834)) ([28bc69f](https://github.com/rom-weaver/rom-weaver/commit/28bc69fe5ccd1bab4049b7bea02bc70bfb3598be))
* **webapp:** restore desktop loom layout ([#844](https://github.com/rom-weaver/rom-weaver/issues/844)) ([7ced4d0](https://github.com/rom-weaver/rom-weaver/commit/7ced4d0c0ac0d43c94680b1742c5489059591a2b))
* **webapp:** simplify idle workflow seams ([#835](https://github.com/rom-weaver/rom-weaver/issues/835)) ([b452e63](https://github.com/rom-weaver/rom-weaver/commit/b452e6376c305898a7fb6cb81d7ec3155ed8014d))

<details>
<summary>Internal</summary>

* cache wasm compiler results ([#784](https://github.com/rom-weaver/rom-weaver/issues/784)) ([29982c8](https://github.com/rom-weaver/rom-weaver/commit/29982c8d80d36702795c9864d04d30222039b0aa))
* check dependabot daily on a fixed UTC-5 clock ([#731](https://github.com/rom-weaver/rom-weaver/issues/731)) ([c17a400](https://github.com/rom-weaver/rom-weaver/commit/c17a400688e579b4c99e0281d599f7ee8719425b))
* **deps-dev:** bump @biomejs/biome from 2.5.11 to 2.5.12 in /packages/rom-weaver-webapp in the linting group ([#724](https://github.com/rom-weaver/rom-weaver/issues/724)) ([6d20d25](https://github.com/rom-weaver/rom-weaver/commit/6d20d255f6c3421344b075f26cd7dc9634af92f3))
* **deps-dev:** bump @types/react-dom from 19.2.5 to 19.2.7 in /packages/rom-weaver-webapp in the react group across 1 directory ([#722](https://github.com/rom-weaver/rom-weaver/issues/722)) ([e2f2f68](https://github.com/rom-weaver/rom-weaver/commit/e2f2f6879d1fbb26a388e7e6c946afb36e4111be))
* **deps-dev:** bump js-yaml from 4.3.1 to 4.3.2 ([#718](https://github.com/rom-weaver/rom-weaver/issues/718)) ([44f4d9b](https://github.com/rom-weaver/rom-weaver/commit/44f4d9b58133f5361ca656af636b1b97940f45ad))
* **deps-dev:** bump oxlint from 1.81.0 to 1.82.0 in the root-npm group ([#758](https://github.com/rom-weaver/rom-weaver/issues/758)) ([135a441](https://github.com/rom-weaver/rom-weaver/commit/135a44177540812f7d6c96ec06bdf944a7817b7e))
* **deps-dev:** bump the build-toolchain group across 1 directory with 4 updates ([#723](https://github.com/rom-weaver/rom-weaver/issues/723)) ([13d91cd](https://github.com/rom-weaver/rom-weaver/commit/13d91cdbcfa5826e498bbab5cb6881d68bf2f408))
* **deps-dev:** bump the linting group across 1 directory with 2 updates ([#790](https://github.com/rom-weaver/rom-weaver/issues/790)) ([79c0ebf](https://github.com/rom-weaver/rom-weaver/commit/79c0ebf178c8cb25ebe04947eb7d3001bc23f350))
* **deps-dev:** bump the linting group in /packages/rom-weaver-webapp with 2 updates ([#759](https://github.com/rom-weaver/rom-weaver/issues/759)) ([81db9ff](https://github.com/rom-weaver/rom-weaver/commit/81db9ff20291a20141f873922388ab9be7745812))
* **deps-dev:** bump the linting group in /packages/rom-weaver-webapp with 2 updates ([#826](https://github.com/rom-weaver/rom-weaver/issues/826)) ([e371419](https://github.com/rom-weaver/rom-weaver/commit/e371419ad9d57a02b8e8bb202208ae1e549d4dd1))
* **deps-dev:** bump the root-npm group with 2 updates ([#825](https://github.com/rom-weaver/rom-weaver/issues/825)) ([2f019e3](https://github.com/rom-weaver/rom-weaver/commit/2f019e3480b5214c4472d1743ba83b98969a8fa8))
* **deps-dev:** bump vite from 8.2.2 to 8.3.0 in /packages/rom-weaver-webapp in the build-toolchain group across 1 directory ([#789](https://github.com/rom-weaver/rom-weaver/issues/789)) ([2f1b88e](https://github.com/rom-weaver/rom-weaver/commit/2f1b88e8cab9fbd36f1ca84d3111064cb2b16a6e))
* **deps:** bump bindgen from 0.72.1 to 0.73.1 ([#728](https://github.com/rom-weaver/rom-weaver/issues/728)) ([ed52de4](https://github.com/rom-weaver/rom-weaver/commit/ed52de4073e5a13b8f273144f58fb08549e886d0))
* **deps:** bump brotli from 8.0.4 to 9.0.0 ([#694](https://github.com/rom-weaver/rom-weaver/issues/694)) ([f49c1a9](https://github.com/rom-weaver/rom-weaver/commit/f49c1a9bdf03856547f0198e0d56e26a62ea767e))
* **deps:** bump crc32fast from 1.5.1 to 1.5.2 in the rust-dependencies group ([#804](https://github.com/rom-weaver/rom-weaver/issues/804)) ([9321619](https://github.com/rom-weaver/rom-weaver/commit/93216199aedde0cbad9503539f4d25ba053b469f))
* **deps:** bump encoding_rs to 0.8.41 ([#761](https://github.com/rom-weaver/rom-weaver/issues/761)) ([7a6adee](https://github.com/rom-weaver/rom-weaver/commit/7a6adee21a9b65fe7decb1704304ea65d835fb45))
* **deps:** bump taiki-e/install-action from 2.87.0 to 2.87.4 in the actions group ([#696](https://github.com/rom-weaver/rom-weaver/issues/696)) ([7e22a4f](https://github.com/rom-weaver/rom-weaver/commit/7e22a4f3ab302d2996d958337c477cd7f663157d))
* **deps:** bump taiki-e/install-action from 2.87.11 to 2.87.12 in the actions group ([#800](https://github.com/rom-weaver/rom-weaver/issues/800)) ([451190c](https://github.com/rom-weaver/rom-weaver/commit/451190c5f60e700d80b43063f612f4bf5bd7ce4b))
* **deps:** bump taiki-e/install-action from 2.87.12 to 2.87.13 in the actions group ([#828](https://github.com/rom-weaver/rom-weaver/issues/828)) ([79efaa2](https://github.com/rom-weaver/rom-weaver/commit/79efaa2631e567ad058b75e04c37f2725a43bc5d))
* **deps:** bump taiki-e/install-action from 2.87.4 to 2.87.7 in the actions group ([#729](https://github.com/rom-weaver/rom-weaver/issues/729)) ([319b507](https://github.com/rom-weaver/rom-weaver/commit/319b507da31a5121fc8eaf046417151257644942))
* **deps:** bump taiki-e/install-action from 2.87.7 to 2.87.8 in the actions group ([#735](https://github.com/rom-weaver/rom-weaver/issues/735)) ([7faca7a](https://github.com/rom-weaver/rom-weaver/commit/7faca7a8c252b9256669d1a8c1d94d69ff95714a))
* **deps:** bump taiki-e/install-action from 2.87.8 to 2.87.11 in the actions group ([#793](https://github.com/rom-weaver/rom-weaver/issues/793)) ([f95bd90](https://github.com/rom-weaver/rom-weaver/commit/f95bd906f07f806482f972f29309cfe6f46e7de5))
* **deps:** bump the other-webapp group across 1 directory with 3 updates ([#760](https://github.com/rom-weaver/rom-weaver/issues/760)) ([ddc880e](https://github.com/rom-weaver/rom-weaver/commit/ddc880e53a920cbc9afd866253ee3bc6152178a9))
* **deps:** bump the other-webapp group across 1 directory with 6 updates ([#695](https://github.com/rom-weaver/rom-weaver/issues/695)) ([b4d017b](https://github.com/rom-weaver/rom-weaver/commit/b4d017bb7f744dc7cf48c7d69fc5a42958f84e81))
* **deps:** bump the other-webapp group across 1 directory with 6 updates ([#725](https://github.com/rom-weaver/rom-weaver/issues/725)) ([b10ce54](https://github.com/rom-weaver/rom-weaver/commit/b10ce54355d165acf20c08bda76bc590896d87ee))
* **deps:** bump the other-webapp group across 1 directory with 8 updates ([#803](https://github.com/rom-weaver/rom-weaver/issues/803)) ([f6a539e](https://github.com/rom-weaver/rom-weaver/commit/f6a539e3949f09cb57d7310c61a3521cf3a5a853))
* **deps:** bump the other-webapp group in /packages/rom-weaver-webapp with 2 updates ([#827](https://github.com/rom-weaver/rom-weaver/issues/827)) ([b4758f4](https://github.com/rom-weaver/rom-weaver/commit/b4758f407b9b56dc9eb07b0e9d314e27f1b967a0))
* **deps:** bump the other-webapp group in /packages/rom-weaver-webapp with 5 updates ([#792](https://github.com/rom-weaver/rom-weaver/issues/792)) ([4bee2de](https://github.com/rom-weaver/rom-weaver/commit/4bee2dea14102011bf68566d8c2d16465848eb9a))
* **deps:** bump the react group across 1 directory with 4 updates ([#788](https://github.com/rom-weaver/rom-weaver/issues/788)) ([a10f949](https://github.com/rom-weaver/rom-weaver/commit/a10f9498acb2010eb57118c6d8e8fb24e0c8d41a))
* **deps:** bump the rust-dependencies group with 2 updates ([#791](https://github.com/rom-weaver/rom-weaver/issues/791)) ([54baf5e](https://github.com/rom-weaver/rom-weaver/commit/54baf5ee48b946237f87835a44809bbae5c9f230))
* **deps:** bump the rust-dependencies group with 3 updates ([#805](https://github.com/rom-weaver/rom-weaver/issues/805)) ([5cf7c3d](https://github.com/rom-weaver/rom-weaver/commit/5cf7c3dd5e9f0635d191c94bf795d873c22fa969))
* **deps:** bump the rust-dependencies group with 5 updates ([#726](https://github.com/rom-weaver/rom-weaver/issues/726)) ([055dcc9](https://github.com/rom-weaver/rom-weaver/commit/055dcc979817df48b0546114fd2dd77303d4d242))
* **deps:** bump zstd from 0.13.3 to 0.14.0 ([#727](https://github.com/rom-weaver/rom-weaver/issues/727)) ([6952e8d](https://github.com/rom-weaver/rom-weaver/commit/6952e8de1dd0b7bfe4f805958f1c251b9a20f62f))
* enable native compiler cache ([#757](https://github.com/rom-weaver/rom-weaver/issues/757)) ([1556204](https://github.com/rom-weaver/rom-weaver/commit/1556204b9821a046d835e6666ed3f11cf6fbca86))
* fold seven CI runners into their neighbours ([#732](https://github.com/rom-weaver/rom-weaver/issues/732)) ([237d448](https://github.com/rom-weaver/rom-weaver/commit/237d448bd7dd3df3540757748db418abbc5fcb51))
* reduce jobs and preserve warm caches ([#748](https://github.com/rom-weaver/rom-weaver/issues/748)) ([4befb11](https://github.com/rom-weaver/rom-weaver/commit/4befb119acc8ef7d9e2919e25f8703f1e7a8d879))
* remove unused files and generate build assets ([#779](https://github.com/rom-weaver/rom-weaver/issues/779)) ([3ce0597](https://github.com/rom-weaver/rom-weaver/commit/3ce0597a6bacf093b44924fee2c203e40e29469c))
* remove unused project files ([#777](https://github.com/rom-weaver/rom-weaver/issues/777)) ([46a1146](https://github.com/rom-weaver/rom-weaver/commit/46a11466a37f42a5ccf5b6dfa9f38f64d9ec658c))
* reuse data caches in webapp e2e jobs ([#716](https://github.com/rom-weaver/rom-weaver/issues/716)) ([ea2fa79](https://github.com/rom-weaver/rom-weaver/commit/ea2fa794d7b902619a01389212dfaa0e29258976))
* share one identify cache key across actions ([#749](https://github.com/rom-weaver/rom-weaver/issues/749)) ([7d422e1](https://github.com/rom-weaver/rom-weaver/commit/7d422e164136d16005096e575102cf57632d44bb))
* stage prebuilt identify data into the webapp image ([#721](https://github.com/rom-weaver/rom-weaver/issues/721)) ([ff842cd](https://github.com/rom-weaver/rom-weaver/commit/ff842cde053088155c4dd47574ccd91d27b802c6))
* use system chrome across chromium jobs ([#781](https://github.com/rom-weaver/rom-weaver/issues/781)) ([bc30a1b](https://github.com/rom-weaver/rom-weaver/commit/bc30a1bd5197ada8871f4f613d961c91189ff908))
* **webapp:** audit same-origin links ([#842](https://github.com/rom-weaver/rom-weaver/issues/842)) ([7d44ac0](https://github.com/rom-weaver/rom-weaver/commit/7d44ac009a7472542c5076fe21a0f543812f1cf3))
* **webapp:** compile the lingui catalogs at build time ([#712](https://github.com/rom-weaver/rom-weaver/issues/712)) ([1304fca](https://github.com/rom-weaver/rom-weaver/commit/1304fca8c685154f4c6e48913e2ae1291a638127))
* **webapp:** cover the 404 page served at a nested path ([#745](https://github.com/rom-weaver/rom-weaver/issues/745)) ([ccca24c](https://github.com/rom-weaver/rom-weaver/commit/ccca24c0ee6c208e2f5163763536646981d51021))
* **webapp:** gate asset sizes on drift from main ([#730](https://github.com/rom-weaver/rom-weaver/issues/730)) ([71438cb](https://github.com/rom-weaver/rom-weaver/commit/71438cb4e939e91ca88e649bf6fc65f827d7babc))
* **webapp:** reduce code and CSS duplication ([#717](https://github.com/rom-weaver/rom-weaver/issues/717)) ([29b99e2](https://github.com/rom-weaver/rom-weaver/commit/29b99e2eeee724b12a7929e20600702eac2bd074))
* **webapp:** remove duplicate design assets ([#778](https://github.com/rom-weaver/rom-weaver/issues/778)) ([d3d4a4b](https://github.com/rom-weaver/rom-weaver/commit/d3d4a4baf9f6beea54bfc4419111247d35599bca))
* **webapp:** serve identify test assets ([#766](https://github.com/rom-weaver/rom-weaver/issues/766)) ([e7df60e](https://github.com/rom-weaver/rom-weaver/commit/e7df60ea43a06218a6c06d47ea2c67e418439ecb))
* **webapp:** use mpa browser server ([#768](https://github.com/rom-weaver/rom-weaver/issues/768)) ([6d64853](https://github.com/rom-weaver/rom-weaver/commit/6d648539f4d4cb3caec0549f56f527dee178f82f))
</details>
</details>

## [0.15.1](https://github.com/rom-weaver/rom-weaver/compare/v0.15.0...v0.15.1) (2026-09-07)


### Bug Fixes

* **docker:** keep man pages and completions in the build context ([#701](https://github.com/rom-weaver/rom-weaver/issues/701)) ([c8a1803](https://github.com/rom-weaver/rom-weaver/commit/c8a1803ac406ffcc48b17df7d09a23f59c137b3b))


<details>
<summary>Internal</summary>


* **deps-dev:** bump @vitejs/plugin-react from 6.1.0 to 6.1.1 in /packages/rom-weaver-webapp in the build-toolchain group ([#691](https://github.com/rom-weaver/rom-weaver/issues/691)) ([5ba243c](https://github.com/rom-weaver/rom-weaver/commit/5ba243c447edb107fd457c4579c79b2685ab0da4))
* **deps-dev:** bump the linting group in /packages/rom-weaver-webapp with 4 updates ([#692](https://github.com/rom-weaver/rom-weaver/issues/692)) ([48d2d8f](https://github.com/rom-weaver/rom-weaver/commit/48d2d8fce25c6870faa223a041d022a40c820b53))
* **deps-dev:** bump the root-npm group with 2 updates ([#690](https://github.com/rom-weaver/rom-weaver/issues/690)) ([43f2639](https://github.com/rom-weaver/rom-weaver/commit/43f2639447de7c4473635168921a6303e3e009d4))
* **deps:** bump the rust-dependencies group with 5 updates ([#693](https://github.com/rom-weaver/rom-weaver/issues/693)) ([5874237](https://github.com/rom-weaver/rom-weaver/commit/587423768a115746ee315226493019a51ffc7458))
* **release:** anchor release-please at the 0.15.0 commit ([#703](https://github.com/rom-weaver/rom-weaver/issues/703)) ([c0960f5](https://github.com/rom-weaver/rom-weaver/commit/c0960f51395e9489806256d3dedd0beeeab4663d))


</details>
## [0.15.0](https://github.com/rom-weaver/rom-weaver/compare/v0.14.1...v0.15.0) (2026-09-06)


### Features

* **cli:** add a setup command for the identify database ([#681](https://github.com/rom-weaver/rom-weaver/issues/681)) ([31f3a14](https://github.com/rom-weaver/rom-weaver/commit/31f3a146c7464e11c7b9d3551f0feaafda8fb554))
* **cli:** install man pages from every method ([#682](https://github.com/rom-weaver/rom-weaver/issues/682)) ([031607d](https://github.com/rom-weaver/rom-weaver/commit/031607d4892d21627352b5b77774f6bc47d86558))
* **patch:** add --patch-select for patch archives ([#680](https://github.com/rom-weaver/rom-weaver/issues/680)) ([ce84536](https://github.com/rom-weaver/rom-weaver/commit/ce84536ee5234e663ddd0e4dde409693d6dbf4bc))


### Documentation

* simplify guides and correct claims ([#679](https://github.com/rom-weaver/rom-weaver/issues/679)) ([702ee1a](https://github.com/rom-weaver/rom-weaver/commit/702ee1a10867fcfc78d382de6ae46c852b2773c3))

## [0.14.1](https://github.com/rom-weaver/rom-weaver/compare/v0.14.0...v0.14.1) (2026-09-05)


### Bug Fixes

* **install:** repair the v0.14.0 install and publish paths ([#677](https://github.com/rom-weaver/rom-weaver/issues/677)) ([4677ec6](https://github.com/rom-weaver/rom-weaver/commit/4677ec6940b1fb4435212ed13fd0720adeea9f32))

## [0.14.0](https://github.com/rom-weaver/rom-weaver/compare/v0.13.0...v0.14.0) (2026-09-05)


### ⚠ BREAKING CHANGES

* **identify:** support only RWFP4 packs ([#604](https://github.com/rom-weaver/rom-weaver/issues/604))

### Features

* **cheats:** add Xploder support ([#576](https://github.com/rom-weaver/rom-weaver/issues/576)) ([52c3131](https://github.com/rom-weaver/rom-weaver/commit/52c3131b350f309516f9d9723c03ccdd2261c9e7))
* identify ROM titles in ingest and tools ([#556](https://github.com/rom-weaver/rom-weaver/issues/556)) ([6138687](https://github.com/rom-weaver/rom-weaver/commit/61386870140dd5b747bf8de953633452e52fbd7e))
* **identify:** add headered ROM hashes ([#646](https://github.com/rom-weaver/rom-weaver/issues/646)) ([6114f18](https://github.com/rom-weaver/rom-weaver/commit/6114f18d9bc07c6998e0389b8ab2910cdc82b9b2))
* **identify:** resolve platforms from the packaged catalog and show the match ([#624](https://github.com/rom-weaver/rom-weaver/issues/624)) ([bd8bfee](https://github.com/rom-weaver/rom-weaver/commit/bd8bfee5e034fee7f69dba674125160f13801b83))
* **identify:** route bare checksums through a per-pack filter index ([#665](https://github.com/rom-weaver/rom-weaver/issues/665)) ([c6fd0ca](https://github.com/rom-weaver/rom-weaver/commit/c6fd0cad9f4bca01fc6967151434570a7e49c18b))
* **identify:** ship compact local database packs ([#587](https://github.com/rom-weaver/rom-weaver/issues/587)) ([1a43b71](https://github.com/rom-weaver/rom-weaver/commit/1a43b7164063254119003dd023f47d2499fae5a3))
* **identify:** show the expected ROM for any rom check ([#625](https://github.com/rom-weaver/rom-weaver/issues/625)) ([5bec8a8](https://github.com/rom-weaver/rom-weaver/commit/5bec8a8651abe0a42149e638e35fb7150278f503))
* **identify:** support only RWFP4 packs ([#604](https://github.com/rom-weaver/rom-weaver/issues/604)) ([5ada593](https://github.com/rom-weaver/rom-weaver/commit/5ada593dd3551578b5cfb240996182989e18e4f0))
* **webapp:** add a landing page at the app root ([#641](https://github.com/rom-weaver/rom-weaver/issues/641)) ([3bcf0bb](https://github.com/rom-weaver/rom-weaver/commit/3bcf0bb7d06aca2f5fa41db39f43db35be607d28))
* **webapp:** add configurable file size units ([#546](https://github.com/rom-weaver/rom-weaver/issues/546)) ([5062f44](https://github.com/rom-weaver/rom-weaver/commit/5062f4417cda91541bec61e82d39a7a021d213cf))
* **webapp:** add github and support links to more menu ([#595](https://github.com/rom-weaver/rom-weaver/issues/595)) ([41683e3](https://github.com/rom-weaver/rom-weaver/commit/41683e3035c2313d8da66fe44b363538bacb0ad3))
* **webapp:** add guided test sample ([#538](https://github.com/rom-weaver/rom-weaver/issues/538)) ([d0cf103](https://github.com/rom-weaver/rom-weaver/commit/d0cf103d8d56a54f723d5e71fd589c37f2026b83))
* **webapp:** add shareable bundle export controls ([#558](https://github.com/rom-weaver/rom-weaver/issues/558)) ([4161da5](https://github.com/rom-weaver/rom-weaver/commit/4161da55c15f55164c765af90605daa17584d909))
* **webapp:** add test header copy controls ([#551](https://github.com/rom-weaver/rom-weaver/issues/551)) ([b996edf](https://github.com/rom-weaver/rom-weaver/commit/b996edfd7e696a8acfa55a8be03048a9346cc69b))
* **webapp:** bulk-toggle patch selection ([#633](https://github.com/rom-weaver/rom-weaver/issues/633)) ([7e75e7f](https://github.com/rom-weaver/rom-weaver/commit/7e75e7f1cc33e8e1640ce1d11be60413e414bb87))
* **webapp:** dye the animations with the chosen accent ([#650](https://github.com/rom-weaver/rom-weaver/issues/650)) ([3c85c0a](https://github.com/rom-weaver/rom-weaver/commit/3c85c0a4da423ab39e1ab961bf5ad2038b45595d))
* **webapp:** edit shared patch details ([#541](https://github.com/rom-weaver/rom-weaver/issues/541)) ([37826a3](https://github.com/rom-weaver/rom-weaver/commit/37826a3b85b7dd1ad9c2445e9657569aa61cd645))
* **webapp:** fill an identified ROM's checks from the record ([#666](https://github.com/rom-weaver/rom-weaver/issues/666)) ([9e2be21](https://github.com/rom-weaver/rom-weaver/commit/9e2be21953d88027bba04af692a5abd86fdd0df8))
* **webapp:** identify hash search, ppf undo page, trim in More menu ([#593](https://github.com/rom-weaver/rom-weaver/issues/593)) ([2e0008c](https://github.com/rom-weaver/rom-weaver/commit/2e0008c7e8ea604491136073ee5571e9f93bdcd4))
* **webapp:** import and compress emulator saves ([#549](https://github.com/rom-weaver/rom-weaver/issues/549)) ([62806d8](https://github.com/rom-weaver/rom-weaver/commit/62806d846e931c9658975c28b0e10f42ceb03d66))
* **webapp:** make sample patches independent ([#552](https://github.com/rom-weaver/rom-weaver/issues/552)) ([884a6d2](https://github.com/rom-weaver/rom-weaver/commit/884a6d251b949852516c45b67adf048e981d64c5))
* **webapp:** make the offline install honest about its size and cost ([#618](https://github.com/rom-weaver/rom-weaver/issues/618)) ([802500b](https://github.com/rom-weaver/rom-weaver/commit/802500b1085f4263181826097e8f79d2cc7c7139))
* **webapp:** relabel post-apply behavior options ([#592](https://github.com/rom-weaver/rom-weaver/issues/592)) ([d269447](https://github.com/rom-weaver/rom-weaver/commit/d26944734f792162f034045e1ff4323432c4dee5))
* **webapp:** share the expected-ROM card with identify ([#640](https://github.com/rom-weaver/rom-weaver/issues/640)) ([0d7e17f](https://github.com/rom-weaver/rom-weaver/commit/0d7e17f9686927044cf18648e139d5f22fb751d2))
* **webapp:** split post-apply controls ([#548](https://github.com/rom-weaver/rom-weaver/issues/548)) ([3261a4d](https://github.com/rom-weaver/rom-weaver/commit/3261a4d5fd5b4083dfbe9912e386191c54803a93))
* **webapp:** split settings sections ([#547](https://github.com/rom-weaver/rom-weaver/issues/547)) ([2bd50a1](https://github.com/rom-weaver/rom-weaver/commit/2bd50a1e1abb8dc11269f2dde064959493f65af8))
* **webapp:** streamline Test game flow ([#537](https://github.com/rom-weaver/rom-weaver/issues/537)) ([b540988](https://github.com/rom-weaver/rom-weaver/commit/b5409889234735c314023078e1fbcf46df7bbbec))
* **webapp:** support PSP tests ([#591](https://github.com/rom-weaver/rom-weaver/issues/591)) ([528aada](https://github.com/rom-weaver/rom-weaver/commit/528aadae92849a7728f7a8d9769ef588fd3a291d))
* **webapp:** use ROM identification across the workflows ([#579](https://github.com/rom-weaver/rom-weaver/issues/579)) ([e67530f](https://github.com/rom-weaver/rom-weaver/commit/e67530f96f4a2c0a71a94f6087be92b7179f1211))
* **webapp:** warm the full offline set in the background ([#603](https://github.com/rom-weaver/rom-weaver/issues/603)) ([3639939](https://github.com/rom-weaver/rom-weaver/commit/36399396d86a11d23310f19b864c0d13d59d1e52))
* **web:** unify dropdown arrows ([#575](https://github.com/rom-weaver/rom-weaver/issues/575)) ([63597be](https://github.com/rom-weaver/rom-weaver/commit/63597be026af4e099fd6cab43bdbf1df3b325a4f))


### Bug Fixes

* **ci:** extract identify archives with a relative tar path ([#668](https://github.com/rom-weaver/rom-weaver/issues/668)) ([821475d](https://github.com/rom-weaver/rom-weaver/commit/821475d1b1f2adf6d3bb91cdfaa93569579b14c7))
* **ci:** install node for the macOS Rust tests ([#676](https://github.com/rom-weaver/rom-weaver/issues/676)) ([effe69d](https://github.com/rom-weaver/rom-weaver/commit/effe69dd6cf1e989f7da99ccd1f02c1544bd1340))
* **ci:** run identify tar from the extraction root ([#669](https://github.com/rom-weaver/rom-weaver/issues/669)) ([034cb8f](https://github.com/rom-weaver/rom-weaver/commit/034cb8f8ab863fc11de73510bb791fc7aa999a6f))
* **ci:** stop shelling out to tar and harden the Windows tooling ([#674](https://github.com/rom-weaver/rom-weaver/issues/674)) ([6642d99](https://github.com/rom-weaver/rom-weaver/commit/6642d99f6a37ed9ca6980a9bfc8b08037dedd329))
* **core:** fold path separators before deduplicating emitted files ([#670](https://github.com/rom-weaver/rom-weaver/issues/670)) ([a9cc230](https://github.com/rom-weaver/rom-weaver/commit/a9cc230cdb5f1d5c0d607bfb6ad1f3be3fee63a5))
* **identify:** match discs staged through ingest ([#597](https://github.com/rom-weaver/rom-weaver/issues/597)) ([24ef1c4](https://github.com/rom-weaver/rom-weaver/commit/24ef1c428a6f3573de2947d1949cddcac9665286))
* **identify:** use Brotli packs for native data ([#605](https://github.com/rom-weaver/rom-weaver/issues/605)) ([f08c334](https://github.com/rom-weaver/rom-weaver/commit/f08c3341d75c4be839379cb84e0dda840ab890e0))
* **nod:** repair the disc reader panics, the Wii FST size and bzip2 ([#629](https://github.com/rom-weaver/rom-weaver/issues/629)) ([eaab8b3](https://github.com/rom-weaver/rom-weaver/commit/eaab8b3580cd974dce785ca22a313e82d2185be9))
* **patches:** repair the djw multi-group encoder and four bound bugs ([#628](https://github.com/rom-weaver/rom-weaver/issues/628)) ([220ae06](https://github.com/rom-weaver/rom-weaver/commit/220ae06027ce664495d48fdb49fe00111eb5a81e))
* **screenshots:** remove duplicate design assets ([#574](https://github.com/rom-weaver/rom-weaver/issues/574)) ([75d9815](https://github.com/rom-weaver/rom-weaver/commit/75d98154434e236003f88faded19b28aa5adb050))
* **webapp:** always prompt for updates ([#594](https://github.com/rom-weaver/rom-weaver/issues/594)) ([69fbaaf](https://github.com/rom-weaver/rom-weaver/commit/69fbaaf341ada0751dbc742bd1dd1b67c0525b13))
* **webapp:** await prerendered shell ([#534](https://github.com/rom-weaver/rom-weaver/issues/534)) ([c2f5e41](https://github.com/rom-weaver/rom-weaver/commit/c2f5e415f496ab6df5308762810d549e9643b838))
* **webapp:** center output format arrow ([#571](https://github.com/rom-weaver/rom-weaver/issues/571)) ([9d19ef3](https://github.com/rom-weaver/rom-weaver/commit/9d19ef3a835b807b5e909ab98ff0e8fca6d2463b))
* **webapp:** compact check rows and rework the file tree ([#573](https://github.com/rom-weaver/rom-weaver/issues/573)) ([fdd33c9](https://github.com/rom-weaver/rom-weaver/commit/fdd33c9ba13e17f1f02652f4c5bd8c31c10fd72d))
* **webapp:** give every cached file a transfer size ([#621](https://github.com/rom-weaver/rom-weaver/issues/621)) ([c26cdeb](https://github.com/rom-weaver/rom-weaver/commit/c26cdebe94c61ec0cb267dd2c50d5a7a6d238faf))
* **webapp:** guard unsupported ROM tests ([#590](https://github.com/rom-weaver/rom-weaver/issues/590)) ([7d36b33](https://github.com/rom-weaver/rom-weaver/commit/7d36b3359cffe67f7f23f2262c83469a5e64cd3e))
* **webapp:** hide mobile doc anchor glyphs ([#554](https://github.com/rom-weaver/rom-weaver/issues/554)) ([1f17fab](https://github.com/rom-weaver/rom-weaver/commit/1f17fabb7d2b2b18d9ba5503589efb23869d8246))
* **webapp:** integrate desktop more menu ([#540](https://github.com/rom-weaver/rom-weaver/issues/540)) ([bb749d4](https://github.com/rom-weaver/rom-weaver/commit/bb749d4903d93d477996fc2378bac18c9ed38451))
* **webapp:** key saves by ROM sha-1 ([#542](https://github.com/rom-weaver/rom-weaver/issues/542)) ([3872963](https://github.com/rom-weaver/rom-weaver/commit/387296322dfcb5a450802c7b4d26622d02d7e05e))
* **webapp:** move file facts into drawer ([#544](https://github.com/rom-weaver/rom-weaver/issues/544)) ([50e02ab](https://github.com/rom-weaver/rom-weaver/commit/50e02ab1be71e82ef31b89cd40e269795e86f5d9))
* **webapp:** move mobile docs controls ([#553](https://github.com/rom-weaver/rom-weaver/issues/553)) ([25b4c19](https://github.com/rom-weaver/rom-weaver/commit/25b4c1978d852a7a58be96a2105d7f3a3c8520bd))
* **webapp:** pad the phone seam for the New here? chip only where it is ([#649](https://github.com/rom-weaver/rom-weaver/issues/649)) ([7969456](https://github.com/rom-weaver/rom-weaver/commit/7969456ae71285617c412f2d296c76eb3deeb8bf))
* **webapp:** preserve edge focus rings ([#545](https://github.com/rom-weaver/rom-weaver/issues/545)) ([692cfce](https://github.com/rom-weaver/rom-weaver/commit/692cfce2c3cc20500b920bbcd0084768583ace91))
* **webapp:** preserve guide links ([#589](https://github.com/rom-weaver/rom-weaver/issues/589)) ([7dc70a6](https://github.com/rom-weaver/rom-weaver/commit/7dc70a6cfb70fc2a9e99f6cee81dfa03e6d9abc3))
* **webapp:** repair the save import dropdown and PatchFile copies ([#627](https://github.com/rom-weaver/rom-weaver/issues/627)) ([d596189](https://github.com/rom-weaver/rom-weaver/commit/d596189863e649609d38963a4e3e37121ba7a1f3))
* **webapp:** retire stale test action ([#562](https://github.com/rom-weaver/rom-weaver/issues/562)) ([87f642b](https://github.com/rom-weaver/rom-weaver/commit/87f642bbb4a309b6fd8b0a846efb29d0c4a98fa3))
* **webapp:** show all identify names ([#639](https://github.com/rom-weaver/rom-weaver/issues/639)) ([f6af5fa](https://github.com/rom-weaver/rom-weaver/commit/f6af5fa0ba0ae9376fff2a1f6c7be04fb820a5bf))
* **webapp:** show output option labels ([#559](https://github.com/rom-weaver/rom-weaver/issues/559)) ([3df61c7](https://github.com/rom-weaver/rom-weaver/commit/3df61c7d2f0ad4ed05098a7be91cb8102686c5a3))
* **webapp:** show the cause of unavailable identify data ([#659](https://github.com/rom-weaver/rom-weaver/issues/659)) ([dc6138a](https://github.com/rom-weaver/rom-weaver/commit/dc6138af358159a0330161162bc651bc146cf96a))
* **webapp:** show workflow settings on desktop ([#572](https://github.com/rom-weaver/rom-weaver/issues/572)) ([2963c40](https://github.com/rom-weaver/rom-weaver/commit/2963c404720f63ba0710fd66de031f83d5adf9f1))
* **webapp:** stabilize mobile hero height ([#638](https://github.com/rom-weaver/rom-weaver/issues/638)) ([67189d4](https://github.com/rom-weaver/rom-weaver/commit/67189d43c37e4ea0c3c757f6f480e88220a034fb))
* **webapp:** stabilize the ROM and patch staging cards ([#647](https://github.com/rom-weaver/rom-weaver/issues/647)) ([9887a9c](https://github.com/rom-weaver/rom-weaver/commit/9887a9c110fd0c99fce89cc7f04e91d9e1a2bd29))
* **webapp:** start EmulatorJS with sound on iOS ([#536](https://github.com/rom-weaver/rom-weaver/issues/536)) ([abd96a2](https://github.com/rom-weaver/rom-weaver/commit/abd96a2a620c4874f9072f448532e4a0b66a8007))
* **webapp:** stop the emulator calling the ejs cdn ([#619](https://github.com/rom-weaver/rom-weaver/issues/619)) ([49822e2](https://github.com/rom-weaver/rom-weaver/commit/49822e25567ea12823d01db72f07c3948daf4451))
* **webapp:** stop the precache freezing the identify index ([#662](https://github.com/rom-weaver/rom-weaver/issues/662)) ([cfbed70](https://github.com/rom-weaver/rom-weaver/commit/cfbed70b263190e4d476ae6f7ac7108092bc8aec))
* **webapp:** widen docs page headings ([#543](https://github.com/rom-weaver/rom-weaver/issues/543)) ([2c8cb90](https://github.com/rom-weaver/rom-weaver/commit/2c8cb9063fd38320f7021d1887d8f2f7d72ce094))


### Performance Improvements

* **ci:** keep identify cache on main ([#642](https://github.com/rom-weaver/rom-weaver/issues/642)) ([e2c0aeb](https://github.com/rom-weaver/rom-weaver/commit/e2c0aebb191902d1af2ad16e0b1f192823f4f5ee))
* **ci:** overlap WebKit audit phases ([#657](https://github.com/rom-weaver/rom-weaver/issues/657)) ([fe66aab](https://github.com/rom-weaver/rom-weaver/commit/fe66aabed0cc998af4dc72f85278cdee38b88b46))
* **ci:** shorten build feedback ([#648](https://github.com/rom-weaver/rom-weaver/issues/648)) ([f7b527b](https://github.com/rom-weaver/rom-weaver/commit/f7b527ba171a3345ac8b072c0bd2a1c9cdfa1883))
* **ci:** shorten pull request gates ([#632](https://github.com/rom-weaver/rom-weaver/issues/632)) ([2c086e2](https://github.com/rom-weaver/rom-weaver/commit/2c086e22855e3857df4dcd6dd9acc3fc7faabcd6))
* **ci:** split webapp checks from static audit ([#656](https://github.com/rom-weaver/rom-weaver/issues/656)) ([418ff3c](https://github.com/rom-weaver/rom-weaver/commit/418ff3c173884b7e2ec638bfb36e81f376312caf))
* **ci:** split webapp journey tests ([#654](https://github.com/rom-weaver/rom-weaver/issues/654)) ([c466d5d](https://github.com/rom-weaver/rom-weaver/commit/c466d5d3f2d884e821f72a0959a8678deb3e025a))
* **wasm:** zero-filled-memory in wasm-opt, flags in the fingerprint ([#600](https://github.com/rom-weaver/rom-weaver/issues/600)) ([2ed7750](https://github.com/rom-weaver/rom-weaver/commit/2ed7750b60c9e7b4be012a0c6b1404877ed114b1))
* **webapp:** remove bundled webfont ([#620](https://github.com/rom-weaver/rom-weaver/issues/620)) ([90f52e4](https://github.com/rom-weaver/rom-weaver/commit/90f52e467dcc9a737b08fe8141314181191345c6))
* **webapp:** serve each guide once and minify inline scripts ([#622](https://github.com/rom-weaver/rom-weaver/issues/622)) ([f07d638](https://github.com/rom-weaver/rom-weaver/commit/f07d6388cbcb24202df098568cb725ffe4179ba0))
* **webapp:** speed up identify loading ([#645](https://github.com/rom-weaver/rom-weaver/issues/645)) ([c6ffad3](https://github.com/rom-weaver/rom-weaver/commit/c6ffad3602e4efd39a904387f92392302affd317))


### Reverts

* **webapp:** restore auto-applied service worker updates ([#617](https://github.com/rom-weaver/rom-weaver/issues/617)) ([3fb67ad](https://github.com/rom-weaver/rom-weaver/commit/3fb67ada34b5b85a44f188611fd45f9b75919a1a))


### Documentation

* **webapp:** document the Test tab ([#535](https://github.com/rom-weaver/rom-weaver/issues/535)) ([ec19b80](https://github.com/rom-weaver/rom-weaver/commit/ec19b803e393c3d681f281191d34b6faae1897eb))


### Styles

* **webapp:** simplify bulk edit control ([#570](https://github.com/rom-weaver/rom-weaver/issues/570)) ([bf7a161](https://github.com/rom-weaver/rom-weaver/commit/bf7a1612eb1e38323e19177be47ace5cf78770a8))


### Developer Experience

* **webapp:** hold worker logs until a page can take them ([#664](https://github.com/rom-weaver/rom-weaver/issues/664)) ([6a5701d](https://github.com/rom-weaver/rom-weaver/commit/6a5701d021aeac2bfbf62bc12266eca49d0e823a))
* **webapp:** relay service worker logs to the page log ([#661](https://github.com/rom-weaver/rom-weaver/issues/661)) ([db2ab45](https://github.com/rom-weaver/rom-weaver/commit/db2ab4530599dfaf89bfe5b95a083979c942ba60))


<details>
<summary>Internal</summary>


* cache built identify packs and emulatorjs vendor drop ([#599](https://github.com/rom-weaver/rom-weaver/issues/599)) ([1bbc154](https://github.com/rom-weaver/rom-weaver/commit/1bbc1547ce5ee25ac4835eb5eef129219d60bef7))
* **cli:** cover compression output planning ([#560](https://github.com/rom-weaver/rom-weaver/issues/560)) ([cbd7d1a](https://github.com/rom-weaver/rom-weaver/commit/cbd7d1a2c071ee41bcd172bcae2d80ed93b2a656))
* **cli:** repair the identify and symlink tests on main ([#631](https://github.com/rom-weaver/rom-weaver/issues/631)) ([23c64dd](https://github.com/rom-weaver/rom-weaver/commit/23c64dd68e13a43e3aec8fed6c9d93fbf35c62d5))
* **containers:** delete the dead create-progress branch ([#630](https://github.com/rom-weaver/rom-weaver/issues/630)) ([309f298](https://github.com/rom-weaver/rom-weaver/commit/309f298a4b84961c93dea4f11afb38c094aa742c))
* cover the crates, wasm layer and webapp ([#626](https://github.com/rom-weaver/rom-weaver/issues/626)) ([a0000c2](https://github.com/rom-weaver/rom-weaver/commit/a0000c28e8c854c21dbd22d8203653cca544df74))
* **coverage:** cover boundary failure paths ([#555](https://github.com/rom-weaver/rom-weaver/issues/555)) ([737e2fe](https://github.com/rom-weaver/rom-weaver/commit/737e2fef116b69b2f8c29ba1a6662db568a21cbf))
* deduplicate shared workflow code ([#658](https://github.com/rom-weaver/rom-weaver/issues/658)) ([5fb0a89](https://github.com/rom-weaver/rom-weaver/commit/5fb0a89f1115e9cd28332128e6a24833be5985f4))
* **deps-dev:** bump @types/react-dom from 19.2.4 to 19.2.5 in /packages/rom-weaver-webapp in the react group ([#608](https://github.com/rom-weaver/rom-weaver/issues/608)) ([ee42d58](https://github.com/rom-weaver/rom-weaver/commit/ee42d588d0a409fc8f96b1736abf456937749fe0))
* **deps-dev:** bump fast-uri from 3.1.5 to 3.1.7 ([#651](https://github.com/rom-weaver/rom-weaver/issues/651)) ([c440a4b](https://github.com/rom-weaver/rom-weaver/commit/c440a4beb591ff2f43b580703e5e40c4bc5316ba))
* **deps-dev:** bump fast-uri from 3.1.5 to 3.1.7 in /packages/rom-weaver-webapp ([#652](https://github.com/rom-weaver/rom-weaver/issues/652)) ([c5bff3f](https://github.com/rom-weaver/rom-weaver/commit/c5bff3f195893aa5fff4055097810cfc552b3ede))
* **deps-dev:** bump oxlint from 1.77.0 to 1.78.0 in the root-npm group ([#563](https://github.com/rom-weaver/rom-weaver/issues/563)) ([e0c721d](https://github.com/rom-weaver/rom-weaver/commit/e0c721d3874026048773307823a7079042303aae))
* **deps-dev:** bump oxlint from 1.79.0 to 1.80.0 in the root-npm group ([#609](https://github.com/rom-weaver/rom-weaver/issues/609)) ([a5f845a](https://github.com/rom-weaver/rom-weaver/commit/a5f845a7bdecbf6e0d6fcd031b6da97822748ed5))
* **deps-dev:** bump the build-toolchain group in /packages/rom-weaver-webapp with 6 updates ([#581](https://github.com/rom-weaver/rom-weaver/issues/581)) ([bbce2e4](https://github.com/rom-weaver/rom-weaver/commit/bbce2e403394c0ad003c9f34812c6116a2959f20))
* **deps-dev:** bump the linting group across 1 directory with 4 updates ([#565](https://github.com/rom-weaver/rom-weaver/issues/565)) ([bcd2f4c](https://github.com/rom-weaver/rom-weaver/commit/bcd2f4cdc9cd5a24633188d8a88139139c706337))
* **deps-dev:** bump the linting group across 1 directory with 4 updates ([#610](https://github.com/rom-weaver/rom-weaver/issues/610)) ([68ae3ec](https://github.com/rom-weaver/rom-weaver/commit/68ae3ec2883fa3be26fae9c93bc2d7358782f7ad))
* **deps-dev:** bump the root-npm group with 3 updates ([#580](https://github.com/rom-weaver/rom-weaver/issues/580)) ([608acf3](https://github.com/rom-weaver/rom-weaver/commit/608acf3e6a1a12aef2cb8ff04ebe7cb57798e334))
* **deps-dev:** bump vite from 8.2.0 to 8.2.1 in /packages/rom-weaver-webapp in the build-toolchain group ([#564](https://github.com/rom-weaver/rom-weaver/issues/564)) ([e324ab5](https://github.com/rom-weaver/rom-weaver/commit/e324ab57a91926fbf3d8cde13424e735c2c3e8f4))
* **deps:** bump cc from 1.4.2 to 1.4.3 in the rust-dependencies group ([#583](https://github.com/rom-weaver/rom-weaver/issues/583)) ([96b9a8a](https://github.com/rom-weaver/rom-weaver/commit/96b9a8a0978b1ac816ee349c0d91a5a4a2e8d14f))
* **deps:** bump lzma-rust2 from 0.18.1 to 0.19.0 ([#584](https://github.com/rom-weaver/rom-weaver/issues/584)) ([55186a0](https://github.com/rom-weaver/rom-weaver/commit/55186a09ca0e39535075e25cad126bf85b47b393))
* **deps:** bump lzma-rust2 from 0.19.0 to 0.20.0 ([#614](https://github.com/rom-weaver/rom-weaver/issues/614)) ([9b6ef38](https://github.com/rom-weaver/rom-weaver/commit/9b6ef38e5061d485b5132eebe6fbd190af076b02))
* **deps:** bump polonius-the-crab from 0.5.0 to 0.6.0 ([#613](https://github.com/rom-weaver/rom-weaver/issues/613)) ([644a7cc](https://github.com/rom-weaver/rom-weaver/commit/644a7ccc3e62abb3f2fda548682fac0a688b5d5c))
* **deps:** bump quick-xml from 0.41.0 to 0.42.0 ([#615](https://github.com/rom-weaver/rom-weaver/issues/615)) ([5c4f463](https://github.com/rom-weaver/rom-weaver/commit/5c4f4632e47e88b76c2fd69f4c428dd9c029e48a))
* **deps:** bump taiki-e/install-action from 2.85.13 to 2.86.4 in the actions group ([#586](https://github.com/rom-weaver/rom-weaver/issues/586)) ([cd363af](https://github.com/rom-weaver/rom-weaver/commit/cd363afa6c11ff06c23441cb0b984f4d6230dcfd))
* **deps:** bump taiki-e/install-action from 2.85.9 to 2.85.13 in the actions group ([#568](https://github.com/rom-weaver/rom-weaver/issues/568)) ([e873ac7](https://github.com/rom-weaver/rom-weaver/commit/e873ac79a59e2a0fb59d0b59f6336751cb5945c6))
* **deps:** bump taiki-e/install-action from 2.86.4 to 2.87.0 in the actions group ([#616](https://github.com/rom-weaver/rom-weaver/issues/616)) ([3db8dfe](https://github.com/rom-weaver/rom-weaver/commit/3db8dfe817b806ba3251a21a0b432cf805b34392))
* **deps:** bump the other-webapp group across 1 directory with 5 updates ([#611](https://github.com/rom-weaver/rom-weaver/issues/611)) ([501e420](https://github.com/rom-weaver/rom-weaver/commit/501e420b544fab1bb7288aa9cd2ccd3acef5ed80))
* **deps:** bump the other-webapp group in /packages/rom-weaver-webapp with 5 updates ([#566](https://github.com/rom-weaver/rom-weaver/issues/566)) ([a432d13](https://github.com/rom-weaver/rom-weaver/commit/a432d1339826e67a72d397dc766cded15b9eea45))
* **deps:** bump the other-webapp group in /packages/rom-weaver-webapp with 6 updates ([#585](https://github.com/rom-weaver/rom-weaver/issues/585)) ([f4f60d9](https://github.com/rom-weaver/rom-weaver/commit/f4f60d9cafe89937af193fc0d245249ddf634c70))
* **deps:** bump the rust-dependencies group with 3 updates ([#612](https://github.com/rom-weaver/rom-weaver/issues/612)) ([097f903](https://github.com/rom-weaver/rom-weaver/commit/097f903a9a805e7a6d6bab3f84f72bb41ed968db))
* **deps:** bump the rust-dependencies group with 7 updates ([#567](https://github.com/rom-weaver/rom-weaver/issues/567)) ([b48d6b2](https://github.com/rom-weaver/rom-weaver/commit/b48d6b22cd90d8f04ef782d0730a38ec840de096))
* fall back to stale playwright browser caches ([#596](https://github.com/rom-weaver/rom-weaver/issues/596)) ([d03e4ff](https://github.com/rom-weaver/rom-weaver/commit/d03e4ff8de71df3f3c309953c63f5bd380349415))
* **identify:** rename the pack format to RWFP1 ([#623](https://github.com/rom-weaver/rom-weaver/issues/623)) ([afd3ca9](https://github.com/rom-weaver/rom-weaver/commit/afd3ca96804722cf29e8fdb0540b0a95692af53c))
* prefer ccache for the cmake C builds ([#602](https://github.com/rom-weaver/rom-weaver/issues/602)) ([4dc2165](https://github.com/rom-weaver/rom-weaver/commit/4dc21659b375b5f22e77963526f7a634f41e5242))
* raise line coverage above 90% ([#660](https://github.com/rom-weaver/rom-weaver/issues/660)) ([1b3b193](https://github.com/rom-weaver/rom-weaver/commit/1b3b1934ae67bf5af31d9b610d5d6c0819dba865))
* reject non-executing test paths ([#557](https://github.com/rom-weaver/rom-weaver/issues/557)) ([e29d949](https://github.com/rom-weaver/rom-weaver/commit/e29d949c254ae14d917f93b73b710f816785674a))
* **webapp:** rename the service worker to rom-weaver-service-worker ([#663](https://github.com/rom-weaver/rom-weaver/issues/663)) ([17e05bd](https://github.com/rom-weaver/rom-weaver/commit/17e05bdfc735345654d14d918ac06c7a3b5d1812))


</details>
## [0.13.0](https://github.com/rom-weaver/rom-weaver/compare/v0.12.3...v0.13.0) (2026-08-12)


### Features

* **cli:** default checksum algorithms ([#512](https://github.com/rom-weaver/rom-weaver/issues/512)) ([2f920dd](https://github.com/rom-weaver/rom-weaver/commit/2f920ddc3ab0bfbbc6a33550aece671201740d01))
* **cli:** infer patch apply outputs ([#511](https://github.com/rom-weaver/rom-weaver/issues/511)) ([4823574](https://github.com/rom-weaver/rom-weaver/commit/4823574753046497f21a8f4fad944171ecae8acd))
* **cli:** infer the apply basis for checksumless patches ([#497](https://github.com/rom-weaver/rom-weaver/issues/497)) ([8393357](https://github.com/rom-weaver/rom-weaver/commit/8393357b802381bd8bdc710dea9e1d149583abbd))
* **cli:** infer the N64 byte order for checksumless patches ([#517](https://github.com/rom-weaver/rom-weaver/issues/517)) ([d0e82ee](https://github.com/rom-weaver/rom-weaver/commit/d0e82ee2256a365e86ee3049b53946186b509664))
* **cli:** overwrite guard, dry-run, ctrl-c cleanup, discoverable flags ([#518](https://github.com/rom-weaver/rom-weaver/issues/518)) ([5dd3489](https://github.com/rom-weaver/rom-weaver/commit/5dd34893599a70370994766dcba3b07287ea52f7))
* **cli:** prove the apply basis from any checksum a patch offers ([#516](https://github.com/rom-weaver/rom-weaver/issues/516)) ([823d1c2](https://github.com/rom-weaver/rom-weaver/commit/823d1c2bd1f430d69dacdd9967cfe94baf0373a5))
* **webapp:** add EmulatorJS Test tab ([#463](https://github.com/rom-weaver/rom-weaver/issues/463)) ([7deb1fd](https://github.com/rom-weaver/rom-weaver/commit/7deb1fd9e6584d9633606563edf3a89cf8d41970))
* **webapp:** call it the test button, say options are not saved ([#496](https://github.com/rom-weaver/rom-weaver/issues/496)) ([0d04be1](https://github.com/rom-weaver/rom-weaver/commit/0d04be115f20c8aa3d3d7740cf8838c33c69ef27))
* **webapp:** choose dropped ROM candidates ([#499](https://github.com/rom-weaver/rom-weaver/issues/499)) ([2f123d6](https://github.com/rom-weaver/rom-weaver/commit/2f123d6deb3b49376f335657a5ac5b97afb65b92))
* **webapp:** label every output option in the header ([#494](https://github.com/rom-weaver/rom-weaver/issues/494)) ([138f8c4](https://github.com/rom-weaver/rom-weaver/commit/138f8c4c6fdf75bbcd53b45ae0cf84515ec85b3f))
* **webapp:** make docs headers self-links ([#485](https://github.com/rom-weaver/rom-weaver/issues/485)) ([3ce42a7](https://github.com/rom-weaver/rom-weaver/commit/3ce42a7e0168b9572b72b74dc46dc99e3319a11a))
* **webapp:** move external actions into footer ([#477](https://github.com/rom-weaver/rom-weaver/issues/477)) ([e4d37ca](https://github.com/rom-weaver/rom-weaver/commit/e4d37cabe53aa121c00ee1c9c8efa788b091ce9b))
* **webapp:** move settings off the dock, more into the nav ([#490](https://github.com/rom-weaver/rom-weaver/issues/490)) ([d2779e9](https://github.com/rom-weaver/rom-weaver/commit/d2779e937207198930567fabf1af7dd29c1093b8))
* **webapp:** restyle the play button, add a setting to hide it ([#492](https://github.com/rom-weaver/rom-weaver/issues/492)) ([59e920e](https://github.com/rom-weaver/rom-weaver/commit/59e920e82b2f64a1d531c954eeb5e0f7ed1af864))
* **webapp:** sync cores from service worker ([#471](https://github.com/rom-weaver/rom-weaver/issues/471)) ([5204325](https://github.com/rom-weaver/rom-weaver/commit/5204325022c384f0c88e5de86b0de0452172ccd2))


### Bug Fixes

* **cli:** stop reading an interleaved Genesis dump as a headered ROM ([#520](https://github.com/rom-weaver/rom-weaver/issues/520)) ([9e1e600](https://github.com/rom-weaver/rom-weaver/commit/9e1e600d66213a2220ad1aa134d6d010e7e00cec))
* **webapp:** avoid docs E2E load timeout ([#525](https://github.com/rom-weaver/rom-weaver/issues/525)) ([1edcb9a](https://github.com/rom-weaver/rom-weaver/commit/1edcb9ad09529c7828cfffbc55a8b4c688fd9d9d))
* **webapp:** center emulator player ([#528](https://github.com/rom-weaver/rom-weaver/issues/528)) ([87848f0](https://github.com/rom-weaver/rom-weaver/commit/87848f0e658bc630d20d7f578147ae674aabde4b))
* **webapp:** default root to apply ([#476](https://github.com/rom-weaver/rom-weaver/issues/476)) ([420008f](https://github.com/rom-weaver/rom-weaver/commit/420008fff8e2c36d736d6eba6608c7cacb56ac97))
* **webapp:** drop the section numbers from the docs outline ([#489](https://github.com/rom-weaver/rom-weaver/issues/489)) ([046eeb9](https://github.com/rom-weaver/rom-weaver/commit/046eeb92e4fc56cf8a6bc1d8a38cbf9a32a2570d))
* **webapp:** enable threaded emulatorjs ([#469](https://github.com/rom-weaver/rom-weaver/issues/469)) ([44b1def](https://github.com/rom-weaver/rom-weaver/commit/44b1defb843e7ce224a01dd9e43a4203831bce45))
* **webapp:** improve output options layout ([#529](https://github.com/rom-weaver/rom-weaver/issues/529)) ([9a1d0a3](https://github.com/rom-weaver/rom-weaver/commit/9a1d0a3e2105711086bd0c3c2ade9d21bedc636a))
* **webapp:** keep applied output name in test tab ([#530](https://github.com/rom-weaver/rom-weaver/issues/530)) ([328c4ac](https://github.com/rom-weaver/rom-weaver/commit/328c4acda6ab7e8f0bad6f526e3ee5c8100d6f7b))
* **webapp:** keep output options in header ([#527](https://github.com/rom-weaver/rom-weaver/issues/527)) ([c217aa0](https://github.com/rom-weaver/rom-weaver/commit/c217aa0c44ad852c098aebe122d7255f0df1dc7e))
* **webapp:** make FAQ answers scannable ([#482](https://github.com/rom-weaver/rom-weaver/issues/482)) ([f753480](https://github.com/rom-weaver/rom-weaver/commit/f753480c20d17f71255c37320f240d7b68585950))
* **webapp:** make onboarding beacon prominent and respect dismissal pre-paint ([#484](https://github.com/rom-weaver/rom-weaver/issues/484)) ([c48202e](https://github.com/rom-weaver/rom-weaver/commit/c48202efb4aa4dc1333b021c8ea6d3a8aa5cfd7b))
* **webapp:** make the emulator usable on phones and iOS ([#491](https://github.com/rom-weaver/rom-weaver/issues/491)) ([7678d42](https://github.com/rom-weaver/rom-weaver/commit/7678d42fc6234d00bc1c9d57fe8f3420ccc4813d))
* **webapp:** remove EmulatorJS controls from storage ([#470](https://github.com/rom-weaver/rom-weaver/issues/470)) ([cb70dd9](https://github.com/rom-weaver/rom-weaver/commit/cb70dd9d78d8667e958a2d5e5595bbafb3dd9f3a))
* **webapp:** remove guide rail scrollbar ([#532](https://github.com/rom-weaver/rom-weaver/issues/532)) ([ac1750d](https://github.com/rom-weaver/rom-weaver/commit/ac1750ddf29071d7c17f88a2a62cb3e3f0ba22fd))
* **webapp:** restyle docs pager to match app controls ([#479](https://github.com/rom-weaver/rom-weaver/issues/479)) ([bbc4053](https://github.com/rom-weaver/rom-weaver/commit/bbc4053ba9af70ea9f599b4504bba7c7688b1f74))
* **webapp:** show full dev channel label ([#480](https://github.com/rom-weaver/rom-weaver/issues/480)) ([e2f01c6](https://github.com/rom-weaver/rom-weaver/commit/e2f01c6b171b1331a670ddde5691f79348002935))
* **webapp:** stop webapp E2E CI flakes ([#486](https://github.com/rom-weaver/rom-weaver/issues/486)) ([8ef2cfa](https://github.com/rom-weaver/rom-weaver/commit/8ef2cfa87f82112080a88a95e9c803c5a0263319))
* **webapp:** store only emulator save data ([#475](https://github.com/rom-weaver/rom-weaver/issues/475)) ([ef60705](https://github.com/rom-weaver/rom-weaver/commit/ef60705c2199a8f6fe81d2105c97fa4bcfec37c9))
* **webapp:** use full docs article width ([#524](https://github.com/rom-weaver/rom-weaver/issues/524)) ([0e69cc2](https://github.com/rom-weaver/rom-weaver/commit/0e69cc2ad65629065b1777d51dd89788b380642b))
* **webapp:** use patch metadata in output names ([#531](https://github.com/rom-weaver/rom-weaver/issues/531)) ([d24c9dc](https://github.com/rom-weaver/rom-weaver/commit/d24c9dc0a6cbb4bf1270dd6b5c260f188d6bde42))


### Performance Improvements

* **webapp:** vendor only the threaded WebGL 2 emulator cores ([#487](https://github.com/rom-weaver/rom-weaver/issues/487)) ([b357f27](https://github.com/rom-weaver/rom-weaver/commit/b357f27412b92e53069f7e0f3c198fd2826d5ccb))


### Documentation

* **explanation:** compare rom-weaver with similar tools ([#474](https://github.com/rom-weaver/rom-weaver/issues/474)) ([d2773a2](https://github.com/rom-weaver/rom-weaver/commit/d2773a26bd26a7bb0f4038157a5836af1c564928))
* **formats:** add support status symbols ([#522](https://github.com/rom-weaver/rom-weaver/issues/522)) ([e3d0320](https://github.com/rom-weaver/rom-weaver/commit/e3d0320a841e1077a7db7eae8e2ddda08fd1781d))
* **webapp:** link docs footers to GitHub ([#481](https://github.com/rom-weaver/rom-weaver/issues/481)) ([20d5cea](https://github.com/rom-weaver/rom-weaver/commit/20d5cea8b63475d583debba3ed7de319798f50a7))


### Styles

* **docs:** remove embedded prose breaks ([#523](https://github.com/rom-weaver/rom-weaver/issues/523)) ([431d221](https://github.com/rom-weaver/rom-weaver/commit/431d221b4299789b9603c019ff83d4f10a354dfd))
* **webapp:** restyle status, storage and changelog dialog tabs ([#473](https://github.com/rom-weaver/rom-weaver/issues/473)) ([4ec9cb1](https://github.com/rom-weaver/rom-weaver/commit/4ec9cb15c2ff6b759463a2157f02b3e548bf013c))


### Internal

* **deps-dev:** bump js-yaml from 4.3.0 to 4.3.1 ([#468](https://github.com/rom-weaver/rom-weaver/issues/468)) ([0e978dc](https://github.com/rom-weaver/rom-weaver/commit/0e978dc8e1ce6eb4b4de5486cca96970430e70eb))
* **deps-dev:** bump oxlint from 1.76.0 to 1.77.0 in the root-npm group ([#504](https://github.com/rom-weaver/rom-weaver/issues/504)) ([c5d2fa0](https://github.com/rom-weaver/rom-weaver/commit/c5d2fa04f7bc4397fdc1b9646407d04ec536e0f5))
* **deps-dev:** bump the build-toolchain group in /packages/rom-weaver-webapp with 2 updates ([#505](https://github.com/rom-weaver/rom-weaver/issues/505)) ([3503791](https://github.com/rom-weaver/rom-weaver/commit/3503791819ceaa60646e17dca33053782ddfc9a6))
* **deps-dev:** bump the linting group in /packages/rom-weaver-webapp with 4 updates ([#506](https://github.com/rom-weaver/rom-weaver/issues/506)) ([4a15756](https://github.com/rom-weaver/rom-weaver/commit/4a157565653f4d3b5baa93884c7b0f01e8513501))
* **deps-dev:** bump the other-webapp group in /packages/rom-weaver-webapp with 3 updates ([#507](https://github.com/rom-weaver/rom-weaver/issues/507)) ([3c04ddb](https://github.com/rom-weaver/rom-weaver/commit/3c04ddbb55677be4255e405a7ad3f5790d48fe24))
* **deps-dev:** bump the react group across 1 directory with 2 updates ([#503](https://github.com/rom-weaver/rom-weaver/issues/503)) ([e13b9e4](https://github.com/rom-weaver/rom-weaver/commit/e13b9e40251709256ead9d623fc7c7e6a015a156))
* **deps:** bump taiki-e/install-action from 2.85.5 to 2.85.9 in the actions group ([#509](https://github.com/rom-weaver/rom-weaver/issues/509)) ([49c2403](https://github.com/rom-weaver/rom-weaver/commit/49c2403b76541fb525c8febc00a3709a14c17e67))
* **deps:** bump the rust-dependencies group with 4 updates ([#508](https://github.com/rom-weaver/rom-weaver/issues/508)) ([0ced28f](https://github.com/rom-weaver/rom-weaver/commit/0ced28fefa311bd836c40759984091c6dcabf21b))
* **parity:** accept the Debian 7-Zip binary name ([#495](https://github.com/rom-weaver/rom-weaver/issues/495)) ([e23942a](https://github.com/rom-weaver/rom-weaver/commit/e23942a87656b2cb54743df6d6a2ce8865131c4b))
* **toolchain:** bump Rust to 1.97.1 ([#498](https://github.com/rom-weaver/rom-weaver/issues/498)) ([c215383](https://github.com/rom-weaver/rom-weaver/commit/c2153836c5c7d154af3e09133f05a268eb093b19))
* **webapp:** isolate asset size gate ([#488](https://github.com/rom-weaver/rom-weaver/issues/488)) ([ca48155](https://github.com/rom-weaver/rom-weaver/commit/ca481557ceb4e2ffb1b6856080fb9dfe2748bdc4))

## [0.12.3](https://github.com/rom-weaver/rom-weaver/compare/v0.12.2...v0.12.3) (2026-08-07)


### Bug Fixes

* **webapp:** keep docs search visible ([#465](https://github.com/rom-weaver/rom-weaver/issues/465)) ([5160760](https://github.com/rom-weaver/rom-weaver/commit/5160760314f09c08da8fed2056cebf0c053c8120))

## [0.12.2](https://github.com/rom-weaver/rom-weaver/compare/v0.12.1...v0.12.2) (2026-08-05)


### Documentation

* **performance:** explain speed and size ([#458](https://github.com/rom-weaver/rom-weaver/issues/458)) ([71dd911](https://github.com/rom-weaver/rom-weaver/commit/71dd911b00872eaaed2d9f15f30b853937a02bcc))


<details>
<summary>Internal</summary>


* deploy previews for every PR commit ([#461](https://github.com/rom-weaver/rom-weaver/issues/461)) ([584b218](https://github.com/rom-weaver/rom-weaver/commit/584b21816e3518695a210fa59e797c841ce32a34))


</details>
## [0.12.1](https://github.com/rom-weaver/rom-weaver/compare/v0.12.0...v0.12.1) (2026-08-05)


### Bug Fixes

* **ci:** retry Lighthouse startup failures ([#454](https://github.com/rom-weaver/rom-weaver/issues/454)) ([524bafd](https://github.com/rom-weaver/rom-weaver/commit/524bafdc99d2105a662299eb2d639997ef50b77f))
* **ci:** use supported Pages pagination ([#455](https://github.com/rom-weaver/rom-weaver/issues/455)) ([4261f6e](https://github.com/rom-weaver/rom-weaver/commit/4261f6ea5bc6989f79bce7eb8bd124ff83355b9d))
* **webapp:** center desktop masthead navigation ([#456](https://github.com/rom-weaver/rom-weaver/issues/456)) ([6264823](https://github.com/rom-weaver/rom-weaver/commit/62648239e7d89477acfad375dda6f3fc346c8d0e))

## [0.12.0](https://github.com/rom-weaver/rom-weaver/compare/v0.11.1...v0.12.0) (2026-08-05)


### ⚠ BREAKING CHANGES

* **containers:** drop obsolete write gates ([#378](https://github.com/rom-weaver/rom-weaver/issues/378))
* **core:** classify z3ds as ROM-specific compression ([#374](https://github.com/rom-weaver/rom-weaver/issues/374))

### Features

* **bundle:** warn on ROM name mismatch ([#290](https://github.com/rom-weaver/rom-weaver/issues/290)) ([f79f166](https://github.com/rom-weaver/rom-weaver/commit/f79f16601ee4439fd4c31d060c02f86613f7b73f))
* **core:** classify z3ds as ROM-specific compression ([#374](https://github.com/rom-weaver/rom-weaver/issues/374)) ([8f0adde](https://github.com/rom-weaver/rom-weaver/commit/8f0adde0433b57b134e5f550ac44a57d37d38a32))
* **tutorial:** add back navigation ([#373](https://github.com/rom-weaver/rom-weaver/issues/373)) ([f4f0cb8](https://github.com/rom-weaver/rom-weaver/commit/f4f0cb8cd4cb88bf2e33bebd18873c039c9d91d0))
* **webapp:** add mobile utility menu ([#411](https://github.com/rom-weaver/rom-weaver/issues/411)) ([a56d8bc](https://github.com/rom-weaver/rom-weaver/commit/a56d8bc9995f0c148e03a34e6af130e95ff2e095))
* **webapp:** rework navigation (prototype + implementation) ([#367](https://github.com/rom-weaver/rom-weaver/issues/367)) ([4aebcd5](https://github.com/rom-weaver/rom-weaver/commit/4aebcd5179aa4681711bb8c950543d6170e96e00))
* **webapp:** unify service and patch icons ([#422](https://github.com/rom-weaver/rom-weaver/issues/422)) ([a978374](https://github.com/rom-weaver/rom-weaver/commit/a97837407e58bdf552ee2dc23e33cce27a9f6b40))


### Bug Fixes

* **ci,test:** address [#415](https://github.com/rom-weaver/rom-weaver/issues/415) code review findings ([#418](https://github.com/rom-weaver/rom-weaver/issues/418)) ([18745ce](https://github.com/rom-weaver/rom-weaver/commit/18745ce87aa9d684bd9c8bd63077fb38482ee893))
* **ci:** make Pages deploys idempotent ([#437](https://github.com/rom-weaver/rom-weaver/issues/437)) ([fa805fd](https://github.com/rom-weaver/rom-weaver/commit/fa805fda4b705b83984f1b12bf853d1a2d885fa9))
* **ci:** stabilize release checks ([#453](https://github.com/rom-weaver/rom-weaver/issues/453)) ([4a1b719](https://github.com/rom-weaver/rom-weaver/commit/4a1b7193dca22fb788bcefd83168849e0b69d00b))
* close all open Dependabot and CodeQL alerts ([#432](https://github.com/rom-weaver/rom-weaver/issues/432)) ([372d386](https://github.com/rom-weaver/rom-weaver/commit/372d386bbb3cf126f31c3387bd4cc3725e4e3d03))
* **docs:** prevent tutorial image flicker ([#402](https://github.com/rom-weaver/rom-weaver/issues/402)) ([fb8dddd](https://github.com/rom-weaver/rom-weaver/commit/fb8dddd750999d338b1e312308c15af1f14f2164))
* **opfs:** clean scratch and show storage inputs ([#419](https://github.com/rom-weaver/rom-weaver/issues/419)) ([d74442e](https://github.com/rom-weaver/rom-weaver/commit/d74442e74029f91537497e2da15181f9cc167927))
* **patches:** plan patch basis correctly ([#387](https://github.com/rom-weaver/rom-weaver/issues/387)) ([d1a2690](https://github.com/rom-weaver/rom-weaver/commit/d1a2690603c2ebc15234dd3b44ed42ab0bd85b41))
* **release:** keep screenshots in sync ([#382](https://github.com/rom-weaver/rom-weaver/issues/382)) ([4e03f91](https://github.com/rom-weaver/rom-weaver/commit/4e03f917f5060e31460e57f113b1506138fddbe1))
* **webapp:** bottom-align mobile dialog controls ([#428](https://github.com/rom-weaver/rom-weaver/issues/428)) ([c401145](https://github.com/rom-weaver/rom-weaver/commit/c401145b1f42ffb240aaff7d8db74c459d68a1f1))
* **webapp:** isolate browser archive inputs ([#442](https://github.com/rom-weaver/rom-weaver/issues/442)) ([daf2f7c](https://github.com/rom-weaver/rom-weaver/commit/daf2f7ccf8c6050803f20210a0102c7352002ad4))
* **webapp:** link branch in status ([#431](https://github.com/rom-weaver/rom-weaver/issues/431)) ([ae6517e](https://github.com/rom-weaver/rom-weaver/commit/ae6517e6fc9cca46d515564853d78501cb7f7d99))
* **webapp:** measure logs viewport on mount ([#426](https://github.com/rom-weaver/rom-weaver/issues/426)) ([ead88dc](https://github.com/rom-weaver/rom-weaver/commit/ead88dc0af6a0240e2fbf9eee31680f7347e365e))
* **webapp:** move mobile utilities into More ([#427](https://github.com/rom-weaver/rom-weaver/issues/427)) ([3947142](https://github.com/rom-weaver/rom-weaver/commit/39471423d9965cbd71f142f16ef728fac172958d))
* **webapp:** preload Docs before switching ([#412](https://github.com/rom-weaver/rom-weaver/issues/412)) ([174e3b5](https://github.com/rom-weaver/rom-weaver/commit/174e3b55e3412ec0f6b4fbc44490a0c1e69a91b0))
* **webapp:** refine update notification ([#433](https://github.com/rom-weaver/rom-weaver/issues/433)) ([9044dbc](https://github.com/rom-weaver/rom-weaver/commit/9044dbc89cc7398bfd2e7595319798a903ed05ec))
* **webapp:** reload brand marks during dev ([#408](https://github.com/rom-weaver/rom-weaver/issues/408)) ([39be7ca](https://github.com/rom-weaver/rom-weaver/commit/39be7ca2d616b78f64bb0401852b8678bddf2277))
* **webapp:** remove wake lock dialog ([#424](https://github.com/rom-weaver/rom-weaver/issues/424)) ([9d77b7f](https://github.com/rom-weaver/rom-weaver/commit/9d77b7f4294172a7a165fe6c44fbb8c221f724f0))
* **webapp:** report build branches ([#430](https://github.com/rom-weaver/rom-weaver/issues/430)) ([b1dbcd5](https://github.com/rom-weaver/rom-weaver/commit/b1dbcd5fc7bbdf9e0bb1102ee2a8a56d3abce2c6))
* **webapp:** rerun output after patch toggle ([#425](https://github.com/rom-weaver/rom-weaver/issues/425)) ([68da040](https://github.com/rom-weaver/rom-weaver/commit/68da040d7a7b4fce8d98587c4b184a2a89a71872))
* **webapp:** restore channel version prefixes ([#421](https://github.com/rom-weaver/rom-weaver/issues/421)) ([d3d0019](https://github.com/rom-weaver/rom-weaver/commit/d3d0019495b63e3d4c0e223f41470c472f168347))
* **webapp:** restore update banner ([#423](https://github.com/rom-weaver/rom-weaver/issues/423)) ([a4508c0](https://github.com/rom-weaver/rom-weaver/commit/a4508c0ff801bc279b31de97f82fdf22d0a44c64))
* **webapp:** show full patch action menus ([#429](https://github.com/rom-weaver/rom-weaver/issues/429)) ([9896c26](https://github.com/rom-weaver/rom-weaver/commit/9896c26c6ed56e10e2383e8cc76f5cfa29705d83))
* **webapp:** show service worker status on mobile ([#444](https://github.com/rom-weaver/rom-weaver/issues/444)) ([353039f](https://github.com/rom-weaver/rom-weaver/commit/353039f3b2c2b694f990bfc719a781a45014243b))
* **webapp:** stop losing staged work on a real navigation ([#409](https://github.com/rom-weaver/rom-weaver/issues/409)) ([be732cf](https://github.com/rom-weaver/rom-weaver/commit/be732cf2ee87ffcfe9f90d8574f1d1740ed3c3fb))
* **webapp:** stop the registrar reloading on a silent worker update ([#389](https://github.com/rom-weaver/rom-weaver/issues/389)) ([320f95f](https://github.com/rom-weaver/rom-weaver/commit/320f95f23bad3e65ff0ba5a71e345c4c9d99b01a))
* **webapp:** widen docs page layout ([#443](https://github.com/rom-weaver/rom-weaver/issues/443)) ([e376b12](https://github.com/rom-weaver/rom-weaver/commit/e376b123e546d8f3e78af360450fc884627294ef))
* **zip:** accept zstd output buffer at eof ([#448](https://github.com/rom-weaver/rom-weaver/issues/448)) ([0476a48](https://github.com/rom-weaver/rom-weaver/commit/0476a48fee7b811d091d4256366b44a9d650cfc7))


### Performance Improvements

* **containers:** recycle parallel extract buffers ([#270](https://github.com/rom-weaver/rom-weaver/issues/270)) ([be43ba7](https://github.com/rom-weaver/rom-weaver/commit/be43ba7282041581ebf8248a64a886f3002bcac9))
* **containers:** restore 7z solid-block alignment ([#369](https://github.com/rom-weaver/rom-weaver/issues/369)) ([2f467d5](https://github.com/rom-weaver/rom-weaver/commit/2f467d52575f26c32d75f488806edf6c938098f6))
* **webapp:** compress and cache generated HTML ([#440](https://github.com/rom-weaver/rom-weaver/issues/440)) ([e9aee11](https://github.com/rom-weaver/rom-weaver/commit/e9aee11714ad4b3425f5f5ebb8ad836006b519cb))
* **webapp:** keep load-time animations on the compositor ([#403](https://github.com/rom-weaver/rom-weaver/issues/403)) ([c9f51eb](https://github.com/rom-weaver/rom-weaver/commit/c9f51ebce07fdd9fc7821a7c6b7b2fdc6efc090c))
* **webapp:** reduce plugin hook build overhead ([#417](https://github.com/rom-weaver/rom-weaver/issues/417)) ([e093b66](https://github.com/rom-weaver/rom-weaver/commit/e093b66354c5a289cfd8e1a9360dbba8f66afd7a))
* **webapp:** split docs pages, search index, changelog, and brand marks into lazy chunks ([#406](https://github.com/rom-weaver/rom-weaver/issues/406)) ([cb2c93b](https://github.com/rom-weaver/rom-weaver/commit/cb2c93bc2d6d3f19c9c4bcea345bf24bc7a54959))
* **webapp:** stop workers downloading the document's chunk ([#404](https://github.com/rom-weaver/rom-weaver/issues/404)) ([ed98461](https://github.com/rom-weaver/rom-weaver/commit/ed98461b38312c392cf83bd5467451fc2b6be77d))


### Reverts

* **webapp:** remove HTML compression and cache delivery ([#445](https://github.com/rom-weaver/rom-weaver/issues/445)) ([5b595f3](https://github.com/rom-weaver/rom-weaver/commit/5b595f352473b50379104902b1bd2e6c23e35d49))


### Documentation

* align guides with current behavior ([#377](https://github.com/rom-weaver/rom-weaver/issues/377)) ([ccfed1f](https://github.com/rom-weaver/rom-weaver/commit/ccfed1f731dc2e5dae12bd147b59ac88ce36c73c))
* clarify first patch tutorial labels ([#413](https://github.com/rom-weaver/rom-weaver/issues/413)) ([7cceefc](https://github.com/rom-weaver/rom-weaver/commit/7cceefcf836b4e2ea93135578c65c087557acb92))
* **cli:** prefer apply terminology ([#401](https://github.com/rom-weaver/rom-weaver/issues/401)) ([e6cd885](https://github.com/rom-weaver/rom-weaver/commit/e6cd88541e3d37bac5a154c595b0be2aa026946c))
* fix screenshot aspect and asset layout ([#399](https://github.com/rom-weaver/rom-weaver/issues/399)) ([86d1758](https://github.com/rom-weaver/rom-weaver/commit/86d175805e13f12967542c5f683aa5041b718101))
* **performance:** update 7z benchmark results ([#450](https://github.com/rom-weaver/rom-weaver/issues/450)) ([aece370](https://github.com/rom-weaver/rom-weaver/commit/aece370a7abb55fd6108450f7e36b07d0a73a8ce))
* **readme:** surface self-hosting quick start ([#397](https://github.com/rom-weaver/rom-weaver/issues/397)) ([059034b](https://github.com/rom-weaver/rom-weaver/commit/059034be65a9c48a8400cf03cfd4554b2385f539))
* **structure:** finish the Diataxis pass ([#396](https://github.com/rom-weaver/rom-weaver/issues/396)) ([cc04fe3](https://github.com/rom-weaver/rom-weaver/commit/cc04fe3de08c0d07e36641f81a3b7d981ffa36fa))
* **structure:** reorganise the guides around Diataxis ([#390](https://github.com/rom-weaver/rom-weaver/issues/390)) ([7079866](https://github.com/rom-weaver/rom-weaver/commit/7079866c7798185c7bea8779850e48404f4cd241))
* tighten documentation prose ([#386](https://github.com/rom-weaver/rom-weaver/issues/386)) ([62aaae2](https://github.com/rom-weaver/rom-weaver/commit/62aaae2b283046a61d3e08bf8f92147490e73580))


### Developer Experience

* **webapp:** lint and format CSS with biome ([#435](https://github.com/rom-weaver/rom-weaver/issues/435)) ([595a77c](https://github.com/rom-weaver/rom-weaver/commit/595a77cc7d5d6139010a2553fba9e2f673c9da43))


<details>
<summary>Internal</summary>


* add temporary HTML cache cleanup workflow ([#446](https://github.com/rom-weaver/rom-weaver/issues/446)) ([f04cb40](https://github.com/rom-weaver/rom-weaver/commit/f04cb4085e4ad798a397b0e89e3aa1ac2c442b3b))
* **ci:** simplify PR title gate ([#384](https://github.com/rom-weaver/rom-weaver/issues/384)) ([b4aa89e](https://github.com/rom-weaver/rom-weaver/commit/b4aa89e0afbf98a605a6cab0634fb159c0795391))
* **cli:** deduplicate disc and checksum flows ([#375](https://github.com/rom-weaver/rom-weaver/issues/375)) ([91e1aaf](https://github.com/rom-weaver/rom-weaver/commit/91e1aaff4ecff10491cfde515a2e6b0fcb980024))
* **containers:** drop obsolete write gates ([#378](https://github.com/rom-weaver/rom-weaver/issues/378)) ([692572a](https://github.com/rom-weaver/rom-weaver/commit/692572a32471d1cdc58aaa684cbee924a13357e2))
* **deps-dev:** bump the linting group in /packages/rom-weaver-webapp with 3 updates ([#391](https://github.com/rom-weaver/rom-weaver/issues/391)) ([8ec07cf](https://github.com/rom-weaver/rom-weaver/commit/8ec07cf7eb738f5503909f959a9ca06401ea7cd6))
* **deps:** bump lzma-rust2 from 0.17.0 to 0.18.0 ([#394](https://github.com/rom-weaver/rom-weaver/issues/394)) ([51c6914](https://github.com/rom-weaver/rom-weaver/commit/51c6914d79c635c56c33a14af70870b89c707c97))
* **deps:** bump taiki-e/install-action from 2 to 2.85.5 in the actions group ([#395](https://github.com/rom-weaver/rom-weaver/issues/395)) ([8cf4cd6](https://github.com/rom-weaver/rom-weaver/commit/8cf4cd66993f03f6964ca44eeb3b0e2bd3194b54))
* **deps:** bump the other-webapp group across 1 directory with 5 updates ([#400](https://github.com/rom-weaver/rom-weaver/issues/400)) ([2c1ce99](https://github.com/rom-weaver/rom-weaver/commit/2c1ce99bc9073fdaa7671aed1ee4f41b837173d5))
* **deps:** bump the rust-dependencies group with 2 updates ([#393](https://github.com/rom-weaver/rom-weaver/issues/393)) ([b743029](https://github.com/rom-weaver/rom-weaver/commit/b7430299f54e98bccb55b6c4c4577b92e9e2c148))
* **docs:** derive shelf state from routes ([#371](https://github.com/rom-weaver/rom-weaver/issues/371)) ([5fdba75](https://github.com/rom-weaver/rom-weaver/commit/5fdba75db7a251c2be1e18f8f0559d56bd145ff4))
* expand coverage across cli, core, checksum, containers, and webapp ([#415](https://github.com/rom-weaver/rom-weaver/issues/415)) ([9fbfa7c](https://github.com/rom-weaver/rom-weaver/commit/9fbfa7c972abb1fe14394b6c9890c13752d47d4c))
* **lint:** strengthen lint coverage ([#438](https://github.com/rom-weaver/rom-weaver/issues/438)) ([bbfdafe](https://github.com/rom-weaver/rom-weaver/commit/bbfdafebbe5f5468e60ca516af7e19151d57144e))
* **parity:** compare archive payload bytes ([#449](https://github.com/rom-weaver/rom-weaver/issues/449)) ([bcb27cf](https://github.com/rom-weaver/rom-weaver/commit/bcb27cfd506ee40ac97d7b2f4a4d71f6d2e5edc0))
* remove temporary Cloudflare cleanup workflow ([#447](https://github.com/rom-weaver/rom-weaver/issues/447)) ([dbb789f](https://github.com/rom-weaver/rom-weaver/commit/dbb789f609dc6330011fa3ca7de7d84f6a85a584))
* **webapp:** avoid unhandled download race ([#398](https://github.com/rom-weaver/rom-weaver/issues/398)) ([91f0b15](https://github.com/rom-weaver/rom-weaver/commit/91f0b15e61c6d4bb5ef7ef4ec565be5153c2dda2))
* **webapp:** drop bundle key mirror ([da581de](https://github.com/rom-weaver/rom-weaver/commit/da581de1ff7022abcdfbb34493931742a7d9bd73))
* **webapp:** drop phantom level state ([#379](https://github.com/rom-weaver/rom-weaver/issues/379)) ([88ba3f3](https://github.com/rom-weaver/rom-weaver/commit/88ba3f37122c758aa0e86971aac6bc5ffe4bd0c0))
* **webapp:** enable type-aware oxlint ([#434](https://github.com/rom-weaver/rom-weaver/issues/434)) ([3de5b03](https://github.com/rom-weaver/rom-weaver/commit/3de5b03e22cc623db7bdac2edc76af55386324e8))
* **webapp:** merge the changelog dialog into the Changelog tab ([#414](https://github.com/rom-weaver/rom-weaver/issues/414)) ([cb4bd50](https://github.com/rom-weaver/rom-weaver/commit/cb4bd5043a229247a6109e54c48daf76e02d7c67))
* **webapp:** reduce cognitive complexity across src/ ([#436](https://github.com/rom-weaver/rom-weaver/issues/436)) ([f3c1794](https://github.com/rom-weaver/rom-weaver/commit/f3c1794f39a45691507b61736f0ac1ab9ead437d))
* **webapp:** remove legacy apply UI ([01ffeee](https://github.com/rom-weaver/rom-weaver/commit/01ffeeebb3876fd120ea51192b2539a69537017a))
* **webapp:** remove stale generated fixtures ([#376](https://github.com/rom-weaver/rom-weaver/issues/376)) ([bb980a8](https://github.com/rom-weaver/rom-weaver/commit/bb980a8c8fd57574dc685f7e3ba58a25a1b97c6c))
* **webapp:** remove workflow dep bags ([3941a01](https://github.com/rom-weaver/rom-weaver/commit/3941a015a311bcda744937b3125127d1b5a79aaf))
* **webapp:** trim compression manager ([79817be](https://github.com/rom-weaver/rom-weaver/commit/79817be3494d426af6fc58c026ca795b67b03991))
* **webapp:** use code splitting option ([#405](https://github.com/rom-weaver/rom-weaver/issues/405)) ([54d8bc1](https://github.com/rom-weaver/rom-weaver/commit/54d8bc1d836bcb21060257f9b65d1f3041e2de9f))


</details>
## [0.11.1](https://github.com/rom-weaver/rom-weaver/compare/v0.11.0...v0.11.1) (2026-08-01)


### Bug Fixes

* **webapp:** prevent stale Cloudflare asset hints ([#370](https://github.com/rom-weaver/rom-weaver/issues/370)) ([7721dce](https://github.com/rom-weaver/rom-weaver/commit/7721dceddc0dff0620a79682944fa6ee789f80a6))

## [0.11.0](https://github.com/rom-weaver/rom-weaver/compare/v0.10.2...v0.11.0) (2026-07-31)


### Features

* **cli:** install docs and completions ([#352](https://github.com/rom-weaver/rom-weaver/issues/352)) ([ecda6b3](https://github.com/rom-weaver/rom-weaver/commit/ecda6b37914d9d338bd781947c6c3e3f401d6f92))
* **docs:** add fuzzy documentation search ([#354](https://github.com/rom-weaver/rom-weaver/issues/354)) ([746e4d9](https://github.com/rom-weaver/rom-weaver/commit/746e4d99ee4585bcd46b4883eae51a54ea51cb1c))
* **release:** ship the CLI release assets as tar.gz archives ([#360](https://github.com/rom-weaver/rom-weaver/issues/360)) ([917600e](https://github.com/rom-weaver/rom-weaver/commit/917600e75cd21e25c2c52733160fc6b0e21f43ef))


### Bug Fixes

* **ci:** keep fallback preview deployments active ([#356](https://github.com/rom-weaver/rom-weaver/issues/356)) ([a967d7a](https://github.com/rom-weaver/rom-weaver/commit/a967d7aaca0b558e77622081ca92ca16c4db0273))
* **release:** keep rom-weaver as the only binary so cargo-binstall resolves ([#358](https://github.com/rom-weaver/rom-weaver/issues/358)) ([09ab199](https://github.com/rom-weaver/rom-weaver/commit/09ab199082839f020440c05e3901c29a8819f667))
* **webapp:** base 404 assets at the root and revalidate cached html ([#365](https://github.com/rom-weaver/rom-weaver/issues/365)) ([ad51821](https://github.com/rom-weaver/rom-weaver/commit/ad518212305c11d3f491e99dfa078255808c1aff))
* **webapp:** center masthead mode rail ([#357](https://github.com/rom-weaver/rom-weaver/issues/357)) ([59260d2](https://github.com/rom-weaver/rom-weaver/commit/59260d27116d47a78c28d35a9eb26af1fa7dd24f))
* **webapp:** link guided sample starts ([#362](https://github.com/rom-weaver/rom-weaver/issues/362)) ([7d5d9f1](https://github.com/rom-weaver/rom-weaver/commit/7d5d9f1f1b8f42e1713bae2aea9c6efb355873d2))
* **webapp:** link pull request build badges ([#359](https://github.com/rom-weaver/rom-weaver/issues/359)) ([946619a](https://github.com/rom-weaver/rom-weaver/commit/946619af4ee5ef3f0ced2937428c1d808b71725c))
* **webapp:** protect PWA footer safe area ([#351](https://github.com/rom-weaver/rom-weaver/issues/351)) ([02a4e56](https://github.com/rom-weaver/rom-weaver/commit/02a4e56301882090bba540f25d3153e28cb9b038))
* **webapp:** rename weave UI to apply ([#364](https://github.com/rom-weaver/rom-weaver/issues/364)) ([724ae54](https://github.com/rom-weaver/rom-weaver/commit/724ae5463516157d822c9dbee5c0e30f8e90b5ab))
* **webapp:** show files drawer for raw inputs ([#355](https://github.com/rom-weaver/rom-weaver/issues/355)) ([5932eef](https://github.com/rom-weaver/rom-weaver/commit/5932eef386d4f9e2c31c538e4d235f26c993eb59))


### Performance Improvements

* **7z:** adopt the 7-zip lzma sdk for the 7z read and write paths ([#248](https://github.com/rom-weaver/rom-weaver/issues/248)) ([de33b7d](https://github.com/rom-weaver/rom-weaver/commit/de33b7da078977a90e6bc23af163bf4fab3aa7fd))
* **7z:** optimize short-period lzma match copies ([#249](https://github.com/rom-weaver/rom-weaver/issues/249)) ([f998a0f](https://github.com/rom-weaver/rom-weaver/commit/f998a0fe8bc8332363d259b33035c5ec1ec4fa82))
* **containers:** align parallel extract chunks to 7z solid blocks ([#271](https://github.com/rom-weaver/rom-weaver/issues/271)) ([0e6d064](https://github.com/rom-weaver/rom-weaver/commit/0e6d064e3b3c42e9e083eff85bcd726f2c8435d7))


### Reverts

* **perf:** exclude 7z solid-block alignment from release ([#366](https://github.com/rom-weaver/rom-weaver/issues/366)) ([719a863](https://github.com/rom-weaver/rom-weaver/commit/719a86381e6f32dcae91cbef4a4aeb862d6d6c6c))


### Documentation

* **cli:** split the cli monolith into task guides and references ([#353](https://github.com/rom-weaver/rom-weaver/issues/353)) ([92995ec](https://github.com/rom-weaver/rom-weaver/commit/92995ecc640c1c2ffc5c6123b818d5f2e56f1a8e))
* document webapp self-hosting ([#363](https://github.com/rom-weaver/rom-weaver/issues/363)) ([2ad5639](https://github.com/rom-weaver/rom-weaver/commit/2ad5639ea6a3e8a87aace65cd5211912c7e50bcf))


### Styles

* **webapp:** show PR badges as links ([#361](https://github.com/rom-weaver/rom-weaver/issues/361)) ([ed5b7f7](https://github.com/rom-weaver/rom-weaver/commit/ed5b7f72482c87c149e5f95cb316d028783deb75))


### Internal

* **attest:** retry a flaky sigstore attestation before failing the job ([#349](https://github.com/rom-weaver/rom-weaver/issues/349)) ([f00543c](https://github.com/rom-weaver/rom-weaver/commit/f00543c820052995622742fedce510bd96f99641))
* fold the stray test/fixtures dir into tests/fixtures ([#350](https://github.com/rom-weaver/rom-weaver/issues/350)) ([7cb6b1f](https://github.com/rom-weaver/rom-weaver/commit/7cb6b1fddca6d42e6c13543f7006666d4772f386))

## [0.10.2](https://github.com/rom-weaver/rom-weaver/compare/v0.10.1...v0.10.2) (2026-07-31)


### Performance Improvements

* **webapp:** shrink the webfont and replay its preload in early hints ([#346](https://github.com/rom-weaver/rom-weaver/issues/346)) ([007b43e](https://github.com/rom-weaver/rom-weaver/commit/007b43e96a47b5cba9540babc3ad9883c75dfbbb))


### Documentation

* document libarchive formats ([#345](https://github.com/rom-weaver/rom-weaver/issues/345)) ([68454da](https://github.com/rom-weaver/rom-weaver/commit/68454daabc9fe863d30df23d9d2ef52566989dbe))

## [0.10.1](https://github.com/rom-weaver/rom-weaver/compare/v0.10.0...v0.10.1) (2026-07-31)


### Bug Fixes

* **ci:** stop the release fan-out skipping past a skipped need ([#338](https://github.com/rom-weaver/rom-weaver/issues/338)) ([dc70afb](https://github.com/rom-weaver/rom-weaver/commit/dc70afb99a6c82a19341a442acff844cbc9a98ff))
* **license:** let github detect agpl-3.0 ([#341](https://github.com/rom-weaver/rom-weaver/issues/341)) ([e6e6154](https://github.com/rom-weaver/rom-weaver/commit/e6e6154b4719d0d0686e0aa7eba3ac91d4a498d3))
* **webapp:** keep the footer on the first phone screen ([#342](https://github.com/rom-weaver/rom-weaver/issues/342)) ([cbc14fc](https://github.com/rom-weaver/rom-weaver/commit/cbc14fc83ad530098e9cc03b05172e6ff36779ee))
* **webapp:** restore the masthead donor links and retire the language picker ([#343](https://github.com/rom-weaver/rom-weaver/issues/343)) ([5080bfd](https://github.com/rom-weaver/rom-weaver/commit/5080bfdf8ec047d7e9898baf7920f42cee39c0d7))


### Internal

* **release:** run the full matrix on the release pull request ([#339](https://github.com/rom-weaver/rom-weaver/issues/339)) ([3d3a57d](https://github.com/rom-weaver/rom-weaver/commit/3d3a57df93b5e9c99ddbb630e5ce8b4f9f5a0c50))

## [0.10.0](https://github.com/rom-weaver/rom-weaver/compare/v0.9.0...v0.10.0) (2026-07-30)


### Features

* **docs:** make browser onboarding task-first ([#317](https://github.com/rom-weaver/rom-weaver/issues/317)) ([cdad936](https://github.com/rom-weaver/rom-weaver/commit/cdad936b297037fefbac6e53d1c7d56986ac60d1))
* **ingest:** stream the recommended output format early ([#272](https://github.com/rom-weaver/rom-weaver/issues/272)) ([2a03bca](https://github.com/rom-weaver/rom-weaver/commit/2a03bca410e6cb9b89a25bad7ed85f2bf2e37167))
* **licenses:** split scoped notices ([#239](https://github.com/rom-weaver/rom-weaver/issues/239)) ([1bdba89](https://github.com/rom-weaver/rom-weaver/commit/1bdba89996f7dbd3032d61f64fbf65627b62faf0))
* **webapp:** add runnable NES samples ([#229](https://github.com/rom-weaver/rom-weaver/issues/229)) ([171fac7](https://github.com/rom-weaver/rom-weaver/commit/171fac71a61fae63a6125f7a86c45e9ddd2ec889))
* **webapp:** crossfade the accent dye on switch ([#335](https://github.com/rom-weaver/rom-weaver/issues/335)) ([914b18c](https://github.com/rom-weaver/rom-weaver/commit/914b18c0420eca5694375820ccb7e9ded87918c3))
* **webapp:** fold onboarding into a New here? quest beacon ([#336](https://github.com/rom-weaver/rom-weaver/issues/336)) ([2685570](https://github.com/rom-weaver/rom-weaver/commit/26855703d68e80926224f320f9b0388643bd4e91))
* **webapp:** guide sample workflows ([#241](https://github.com/rom-weaver/rom-weaver/issues/241)) ([ff6e6d7](https://github.com/rom-weaver/rom-weaver/commit/ff6e6d7b6376b40e296a88607732a4cb98eb11ba))
* **webapp:** improve agent-readable content ([#269](https://github.com/rom-weaver/rom-weaver/issues/269)) ([48d3101](https://github.com/rom-weaver/rom-weaver/commit/48d3101bdbc42eecefcea008ae09efc7347b8ea4))
* **webapp:** make apply route canonical ([#320](https://github.com/rom-weaver/rom-weaver/issues/320)) ([eb2ff51](https://github.com/rom-weaver/rom-weaver/commit/eb2ff51cac04511a215cdcadada3a3954bfdc07a))
* **webapp:** navigate mobile guides from a sticky trail ([#316](https://github.com/rom-weaver/rom-weaver/issues/316)) ([80fff32](https://github.com/rom-weaver/rom-weaver/commit/80fff327f0c82c972043428a2db8018fc25a1593))
* **webapp:** pair MD5 with SHA-1 on wide check drawers ([#284](https://github.com/rom-weaver/rom-weaver/issues/284)) ([cbf97ee](https://github.com/rom-weaver/rom-weaver/commit/cbf97ee2595c43619516970be9161df65280696a))
* **webapp:** pick accent and language from the masthead ([#321](https://github.com/rom-weaver/rom-weaver/issues/321)) ([9684519](https://github.com/rom-weaver/rom-weaver/commit/96845192b80bf3f4ba70f183f97e3d9729709a88))
* **webapp:** refine guided onboarding ([#327](https://github.com/rom-weaver/rom-weaver/issues/327)) ([061cd91](https://github.com/rom-weaver/rom-weaver/commit/061cd91e28fe32301375ebbdacfad3984b1c42e0))
* **webapp:** refine masthead and footer layout ([#324](https://github.com/rom-weaver/rom-weaver/issues/324)) ([e0ec604](https://github.com/rom-weaver/rom-weaver/commit/e0ec604c51cef91f02fbfe93eaa2763f876f6789))
* **webapp:** reset page without reload ([#307](https://github.com/rom-weaver/rom-weaver/issues/307)) ([179b6fa](https://github.com/rom-weaver/rom-weaver/commit/179b6fa228796ac4ada3586f45f17e3963dc82c9))
* **webapp:** show release notes on updates ([#286](https://github.com/rom-weaver/rom-weaver/issues/286)) ([014c9b1](https://github.com/rom-weaver/rom-weaver/commit/014c9b16625940bf057d93f9b6729d17af6725ca))
* **webapp:** show runtime status ([#230](https://github.com/rom-weaver/rom-weaver/issues/230)) ([4f5137a](https://github.com/rom-weaver/rom-weaver/commit/4f5137a463fbb86b1a3e336356d210d1320d1572))


### Bug Fixes

* **a11y:** trap modal focus ([#240](https://github.com/rom-weaver/rom-weaver/issues/240)) ([689cbdc](https://github.com/rom-weaver/rom-weaver/commit/689cbdcc5d8682a020b4e2b96d97129a47da14d4))
* **changelog:** 0.8.0 changelog header ([#291](https://github.com/rom-weaver/rom-weaver/issues/291)) ([1260003](https://github.com/rom-weaver/rom-weaver/commit/126000317d118943df5cc7f472aec96ad9e79a51))
* **ci:** avoid ghost preview deployments ([#280](https://github.com/rom-weaver/rom-weaver/issues/280)) ([20af7e3](https://github.com/rom-weaver/rom-weaver/commit/20af7e32d9fbb4a9255b9103d498c91713589a64))
* **ci:** do not cache asset errors ([#226](https://github.com/rom-weaver/rom-weaver/issues/226)) ([9f8e3ef](https://github.com/rom-weaver/rom-weaver/commit/9f8e3ef4f4c31a0483804135c648a1a39ee75a39))
* **ci:** prune stale preview deployments ([#330](https://github.com/rom-weaver/rom-weaver/issues/330)) ([f0274f7](https://github.com/rom-weaver/rom-weaver/commit/f0274f76c705584c7ea7eb6cdb450d0c7a254577))
* **ci:** restore cached preview deployments ([#306](https://github.com/rom-weaver/rom-weaver/issues/306)) ([b0bc253](https://github.com/rom-weaver/rom-weaver/commit/b0bc25369d879f84c76ca5e6ee956f0255360858))
* **containers:** keep the extract hash budget off the worker count ([#252](https://github.com/rom-weaver/rom-weaver/issues/252)) ([a3ae9ab](https://github.com/rom-weaver/rom-weaver/commit/a3ae9ab7d874811ed7587a9b9ac3e7d31b33e819))
* **containers:** stop padding archives to the libarchive block size ([#254](https://github.com/rom-weaver/rom-weaver/issues/254)) ([0b3676e](https://github.com/rom-weaver/rom-weaver/commit/0b3676eb1d2e7a96a7ddd856b29374866cce5448))
* **licenses:** align NOTICE table ([#236](https://github.com/rom-weaver/rom-weaver/issues/236)) ([58a2ea7](https://github.com/rom-weaver/rom-weaver/commit/58a2ea730c366c32bcef89863ebfeeecdf9b365f))
* **react:** stop selecting all by default ([#224](https://github.com/rom-weaver/rom-weaver/issues/224)) ([2e35815](https://github.com/rom-weaver/rom-weaver/commit/2e358159f38ccd465cb775cd521b4aa2b210b071))
* **security:** remove unsafe HTML test regex ([#303](https://github.com/rom-weaver/rom-weaver/issues/303)) ([5ce335d](https://github.com/rom-weaver/rom-weaver/commit/5ce335d56bd01f4414f99472353b8eb7fa2bcb64))
* **wasm:** bound per-entry OPFS handles and fix thread mount resolution ([#219](https://github.com/rom-weaver/rom-weaver/issues/219)) ([7321ffd](https://github.com/rom-weaver/rom-weaver/commit/7321ffdade0a4570f0bfc570c4e85087ee9c9217))
* **wasm:** close retired thread workers ([#221](https://github.com/rom-weaver/rom-weaver/issues/221)) ([88c739a](https://github.com/rom-weaver/rom-weaver/commit/88c739aa87e57c4bf123bd20504bb6e30442139c))
* **wasm:** keep nested chd extracts parallel ([#278](https://github.com/rom-weaver/rom-weaver/issues/278)) ([b192b0a](https://github.com/rom-weaver/rom-weaver/commit/b192b0a545ad5080970e336eec024d30a7df9874))
* **webapp:** add masthead navigation links ([#265](https://github.com/rom-weaver/rom-weaver/issues/265)) ([c4ba5cd](https://github.com/rom-weaver/rom-weaver/commit/c4ba5cdba4d9a23ca90556bb5dde8392dcd9e757))
* **webapp:** align branding and discoverability ([#222](https://github.com/rom-weaver/rom-weaver/issues/222)) ([b03efdf](https://github.com/rom-weaver/rom-weaver/commit/b03efdf0edc535baaede16b6d3a65fa30a54cc7f))
* **webapp:** apply mobile runner hardening on Android too ([#261](https://github.com/rom-weaver/rom-weaver/issues/261)) ([433b06d](https://github.com/rom-weaver/rom-weaver/commit/433b06d8e37f7668d1e88dafb335247889d50845))
* **webapp:** cache offline 404 fallback ([#323](https://github.com/rom-weaver/rom-weaver/issues/323)) ([41f3c51](https://github.com/rom-weaver/rom-weaver/commit/41f3c51c4c843961f03f38477c225d4cc3305e85))
* **webapp:** center mobile swap control ([#253](https://github.com/rom-weaver/rom-weaver/issues/253)) ([e142271](https://github.com/rom-weaver/rom-weaver/commit/e14227105e8fc0cd9edaf31ece878f9fb1417487))
* **webapp:** drop the staging bar's lagging width transition ([#267](https://github.com/rom-weaver/rom-weaver/issues/267)) ([818dbe6](https://github.com/rom-weaver/rom-weaver/commit/818dbe6f5f03902347f08b7c34ef4bc43a9bb954))
* **webapp:** drop the www redirect _redirects could never apply ([#296](https://github.com/rom-weaver/rom-weaver/issues/296)) ([543e1ef](https://github.com/rom-weaver/rom-weaver/commit/543e1ef6eb4bd930d2b3c9a2e90cacee08f53be8))
* **webapp:** hand the guide card between anchors instead of gliding it ([#285](https://github.com/rom-weaver/rom-weaver/issues/285)) ([2e3cf0a](https://github.com/rom-weaver/rom-weaver/commit/2e3cf0a0b11b28db3cf6f0798a468ed28e0133cd))
* **webapp:** hint the entry module with rel=preload so the 103 carries it ([#295](https://github.com/rom-weaver/rom-weaver/issues/295)) ([ed6d9b5](https://github.com/rom-weaver/rom-weaver/commit/ed6d9b5043be4b4474c9a76c3010ee75367e50cb))
* **webapp:** hold the theme wipe class across overlapping toggles ([#322](https://github.com/rom-weaver/rom-weaver/issues/322)) ([4590793](https://github.com/rom-weaver/rom-weaver/commit/4590793a66b3997d23ae26951164d4bb3ddb016e))
* **webapp:** isolate concurrent TLS certificates ([#260](https://github.com/rom-weaver/rom-weaver/issues/260)) ([88f5b7e](https://github.com/rom-weaver/rom-weaver/commit/88f5b7e53cc73a64b47b58be066c07bd88ca672b))
* **webapp:** keep check rows clear of their marks on mobile ([#282](https://github.com/rom-weaver/rom-weaver/issues/282)) ([540f896](https://github.com/rom-weaver/rom-weaver/commit/540f896d6e4eae014aa3ed2da23d7da8def2b208))
* **webapp:** keep internal navigation in the shell ([#332](https://github.com/rom-weaver/rom-weaver/issues/332)) ([6d545cd](https://github.com/rom-weaver/rom-weaver/commit/6d545cd3bd34f08cb4252470c004c90707891768))
* **webapp:** let the theme wipe use view transitions on iOS ([#274](https://github.com/rom-weaver/rom-weaver/issues/274)) ([5124921](https://github.com/rom-weaver/rom-weaver/commit/5124921645435d59701f3cad4d4c8884e089f6ee))
* **webapp:** log runtime status changes ([#318](https://github.com/rom-weaver/rom-weaver/issues/318)) ([d962b35](https://github.com/rom-weaver/rom-weaver/commit/d962b35be761a9223fa9c33cc12858bfaba1a33c))
* **webapp:** precache every route's own document for offline visits ([#281](https://github.com/rom-weaver/rom-weaver/issues/281)) ([d78df4b](https://github.com/rom-weaver/rom-weaver/commit/d78df4bcb794cc36c8cfd776e2ecf349a723d068))
* **webapp:** prevent beta navigation flash ([#333](https://github.com/rom-weaver/rom-weaver/issues/333)) ([9393d29](https://github.com/rom-weaver/rom-weaver/commit/9393d295f3670a81312b0c072712db78fc56c809))
* **webapp:** prevent partial settings modal ([#334](https://github.com/rom-weaver/rom-weaver/issues/334)) ([18f7681](https://github.com/rom-weaver/rom-weaver/commit/18f768144a23194e8b6cc6efe258065db3546c20))
* **webapp:** prevent partial settings modal render ([#232](https://github.com/rom-weaver/rom-weaver/issues/232)) ([303e2b0](https://github.com/rom-weaver/rom-weaver/commit/303e2b0655872f3c9b84caeabe28120eece48b69))
* **webapp:** render 404 in the app shell ([#228](https://github.com/rom-weaver/rom-weaver/issues/228)) ([063989e](https://github.com/rom-weaver/rom-weaver/commit/063989e88240350c54effdcceb27d6a40e693661))
* **webapp:** resolve docs security alerts ([#287](https://github.com/rom-weaver/rom-weaver/issues/287)) ([3516fcb](https://github.com/rom-weaver/rom-weaver/commit/3516fcbbda18d5a8623c94d7d182fb0ca0817e79))
* **webapp:** resolve session and sample urls from the app base ([#251](https://github.com/rom-weaver/rom-weaver/issues/251)) ([15683ea](https://github.com/rom-weaver/rom-weaver/commit/15683ea492e6291cc81f8d5d8b1ccadb08d8c24c))
* **webapp:** restore the overrides the css layer split inverted ([#313](https://github.com/rom-weaver/rom-weaver/issues/313)) ([1f71768](https://github.com/rom-weaver/rom-weaver/commit/1f71768f2b872a0db85cdef4833bdecc21572b50))
* **webapp:** reuse unchanged dev wasm ([#326](https://github.com/rom-weaver/rom-weaver/issues/326)) ([990dd27](https://github.com/rom-weaver/rom-weaver/commit/990dd2762ca258db769ce26125c488731fdeb300))
* **webapp:** settle in-flight operations before disposing a workflow ([#255](https://github.com/rom-weaver/rom-weaver/issues/255)) ([703b6e3](https://github.com/rom-weaver/rom-weaver/commit/703b6e318cd8a4c4f776092802413ae1bc548e4f))
* **webapp:** shrink the empty hero when the viewport is short ([#328](https://github.com/rom-weaver/rom-weaver/issues/328)) ([718d4b6](https://github.com/rom-weaver/rom-weaver/commit/718d4b6e4edfdee010816480a5b5afe425f1f5be))
* **webapp:** simplify 404 recovery ([#319](https://github.com/rom-weaver/rom-weaver/issues/319)) ([1c57136](https://github.com/rom-weaver/rom-weaver/commit/1c57136c008ddb722960ecd64f593d9a5a82e35c))
* **webapp:** size and fit the checks drawer on mobile ([#314](https://github.com/rom-weaver/rom-weaver/issues/314)) ([652378a](https://github.com/rom-weaver/rom-weaver/commit/652378acb41a73b6131c1941648fe9129dd49fcb))
* **webapp:** smooth progress bars without trailing the readout ([#273](https://github.com/rom-weaver/rom-weaver/issues/273)) ([ac70144](https://github.com/rom-weaver/rom-weaver/commit/ac70144c33a088e839b40e6788c166b46feac557))
* **webapp:** stabilize font loading ([#325](https://github.com/rom-weaver/rom-weaver/issues/325)) ([843f310](https://github.com/rom-weaver/rom-weaver/commit/843f310e6230cea9be4830c27234370355ca6980))
* **webapp:** stabilize initial thread count ([#227](https://github.com/rom-weaver/rom-weaver/issues/227)) ([a45c259](https://github.com/rom-weaver/rom-weaver/commit/a45c2595c8ca67f5103b2e7dfdde088e8536a14c))
* **webapp:** stabilize runtime status at load ([#242](https://github.com/rom-weaver/rom-weaver/issues/242)) ([24495ae](https://github.com/rom-weaver/rom-weaver/commit/24495ae88767fb053369312b60ed1754d27816ab))
* **webapp:** stop the guide highlight shaking on scroll ([#279](https://github.com/rom-weaver/rom-weaver/issues/279)) ([2dda535](https://github.com/rom-weaver/rom-weaver/commit/2dda535361e62f5c91bd862d8c8260351a050024))
* **webapp:** stop two new patch checks from trading focus forever ([#288](https://github.com/rom-weaver/rom-weaver/issues/288)) ([6166013](https://github.com/rom-weaver/rom-weaver/commit/616601315792d4a052c2df2f503bad1c385b5394))
* **webapp:** strip suggested output extension ([#250](https://github.com/rom-weaver/rom-weaver/issues/250)) ([db2d736](https://github.com/rom-weaver/rom-weaver/commit/db2d7360fb3835685154efd80c17be46b7782e36))


### Performance Improvements

* **7z:** match 7-Zip's lzma2 dictionary sizes and seed the parallel blocks ([#247](https://github.com/rom-weaver/rom-weaver/issues/247)) ([8d10d42](https://github.com/rom-weaver/rom-weaver/commit/8d10d4287cb4af0b377b38dfc04b72d88edbf9a5))
* **ci:** shorten pull request builds ([#289](https://github.com/rom-weaver/rom-weaver/issues/289)) ([461005d](https://github.com/rom-weaver/rom-weaver/commit/461005dee97ad9cb98bd823cb783d39d127b6627))
* **ci:** stop pull requests building Docker legs that cannot fail ([#304](https://github.com/rom-weaver/rom-weaver/issues/304)) ([32cd4f9](https://github.com/rom-weaver/rom-weaver/commit/32cd4f9d915fc38280dcf2afdf802ea9ced4d0b8))
* **containers:** balance parallel extract chunks by bytes ([#257](https://github.com/rom-weaver/rom-weaver/issues/257)) ([a7f620e](https://github.com/rom-weaver/rom-weaver/commit/a7f620e4d746e932d0cc20d7a57a51e0eea428f8))
* **containers:** overlap single-file archive extract with its writer ([#245](https://github.com/rom-weaver/rom-weaver/issues/245)) ([3bf615b](https://github.com/rom-weaver/rom-weaver/commit/3bf615ba172cb5bbfff1ecb0e4137ea682e10007))
* **e2e:** reduce browser test contention ([#220](https://github.com/rom-weaver/rom-weaver/issues/220)) ([158d160](https://github.com/rom-weaver/rom-weaver/commit/158d16032dc43de5a056f9169e8b0bbc62e2c95e))
* **webapp:** collapse the css layers to one per load phase ([#315](https://github.com/rom-weaver/rom-weaver/issues/315)) ([6b8e907](https://github.com/rom-weaver/rom-weaver/commit/6b8e907c101ef421f285cd4f0b9c0bd2f940c19a))
* **webapp:** defer browser runtime loading ([#331](https://github.com/rom-weaver/rom-weaver/issues/331)) ([29887e8](https://github.com/rom-weaver/rom-weaver/commit/29887e8a05f45fe2110e38a3e917a68ad2a380ad))
* **webapp:** defer inactive interface chunks ([#223](https://github.com/rom-weaver/rom-weaver/issues/223)) ([bbfd0b2](https://github.com/rom-weaver/rom-weaver/commit/bbfd0b2f76ceb72c5c5f3bcd9730424f7d87e1ed))
* **webapp:** defer runtime preload ([#243](https://github.com/rom-weaver/rom-weaver/issues/243)) ([1a11f01](https://github.com/rom-weaver/rom-weaver/commit/1a11f01223101c986cf6491e13d29e727c117fca))
* **webapp:** hint the critical CSS and entry module via Link headers ([#293](https://github.com/rom-weaver/rom-weaver/issues/293)) ([b9292d6](https://github.com/rom-weaver/rom-weaver/commit/b9292d6c462ae620f307b58df5a235f36c2641aa))
* **webapp:** pause hidden dropveil animation ([#298](https://github.com/rom-weaver/rom-weaver/issues/298)) ([4225bef](https://github.com/rom-weaver/rom-weaver/commit/4225bef9c30f4a5d55bae16237395f09834072f1))
* **webapp:** preload log dialog ([#234](https://github.com/rom-weaver/rom-weaver/issues/234)) ([f5ddcfc](https://github.com/rom-weaver/rom-weaver/commit/f5ddcfca3a89a0ca835d2e7c5ce4ee47e16fd15d))
* **webapp:** preload settings dialog ([#237](https://github.com/rom-weaver/rom-weaver/issues/237)) ([68ea74e](https://github.com/rom-weaver/rom-weaver/commit/68ea74e371525c9ff14969ebc3b1c768995b2e44))
* **webapp:** share the worker runtime chunk ([#294](https://github.com/rom-weaver/rom-weaver/issues/294)) ([4aca8b1](https://github.com/rom-weaver/rom-weaver/commit/4aca8b11ba60f758f81edc09d39dc0ff3ebc79cd))
* **webapp:** split interaction-only and docs css off the critical path ([#297](https://github.com/rom-weaver/rom-weaver/issues/297)) ([efec837](https://github.com/rom-weaver/rom-weaver/commit/efec8370955b4de9befddc439cf0e363023bb6fb))


### Documentation

* move Claude instructions to agents ([#231](https://github.com/rom-weaver/rom-weaver/issues/231)) ([7efe6aa](https://github.com/rom-weaver/rom-weaver/commit/7efe6aad4d6fcd6180d4e62b8d9ef30d6962bf8c))
* **readme:** add performance brief ([#217](https://github.com/rom-weaver/rom-weaver/issues/217)) ([643969c](https://github.com/rom-weaver/rom-weaver/commit/643969c3bc142f40b5a25f2934b8dd5e7747de4b))
* require linked worktrees ([#233](https://github.com/rom-weaver/rom-weaver/issues/233)) ([557958b](https://github.com/rom-weaver/rom-weaver/commit/557958b03bb7ed7f925c32c7f1d91b96fcb90810))
* **screenshots:** use high-density WebP captures ([#308](https://github.com/rom-weaver/rom-weaver/issues/308)) ([ea539ba](https://github.com/rom-weaver/rom-weaver/commit/ea539bae80b75f6df599e9026f45aa14aa2b4c02))
* **webapp:** publish usage guides ([#225](https://github.com/rom-weaver/rom-weaver/issues/225)) ([ee7bd82](https://github.com/rom-weaver/rom-weaver/commit/ee7bd82bd6b4395bac00e400d688dad589004299))
* **webapp:** shelve guides by folder and track reading position ([#276](https://github.com/rom-weaver/rom-weaver/issues/276)) ([27427c8](https://github.com/rom-weaver/rom-weaver/commit/27427c8149d319452d54eb8ea5799f1f6ef423d2))


### Internal

* avoid rebuilding WASM for attribution changes ([#300](https://github.com/rom-weaver/rom-weaver/issues/300)) ([04c384b](https://github.com/rom-weaver/rom-weaver/commit/04c384b120c6efd24658e53e8e563543b694234e))
* **docs:** lint owned Markdown ([#235](https://github.com/rom-weaver/rom-weaver/issues/235)) ([db07376](https://github.com/rom-weaver/rom-weaver/commit/db073760a1b16a0a6ab0a1ac634c71af459d949b))
* **mise:** route cmake C compiles through sccache ([#309](https://github.com/rom-weaver/rom-weaver/issues/309)) ([fcbb5bc](https://github.com/rom-weaver/rom-weaver/commit/fcbb5bc22b6c1d0fcc72f65a60fdfe11f01e1f1c))
* prune superseded preview deployments ([#256](https://github.com/rom-weaver/rom-weaver/issues/256)) ([12e83f8](https://github.com/rom-weaver/rom-weaver/commit/12e83f8959e166bc8f08fc14b275b4950e2c0cfc))
* **release:** gate PR creation on main CI ([#310](https://github.com/rom-weaver/rom-weaver/issues/310)) ([3bad286](https://github.com/rom-weaver/rom-weaver/commit/3bad2864f47fe27ffaf07fc9849b229d0ef888b3))
* **scripts:** benchmark solid-archive extract amplification ([#258](https://github.com/rom-weaver/rom-weaver/issues/258)) ([be17daf](https://github.com/rom-weaver/rom-weaver/commit/be17dafa7d07c6195f510a02073621ac8dad8409))
* **webapp:** add bundle analyzer ([#329](https://github.com/rom-weaver/rom-weaver/issues/329)) ([ece8fa7](https://github.com/rom-weaver/rom-weaver/commit/ece8fa77aa14c290cd932f00b41ad8cc5d3f6159))
* **webapp:** add lighthouse and size performance budgets ([#244](https://github.com/rom-weaver/rom-weaver/issues/244)) ([c3e6ff2](https://github.com/rom-weaver/rom-weaver/commit/c3e6ff2dbd8c2c0e502740e0479e1c5fa5ecf2a1))
* **webapp:** cover every page offline ([#283](https://github.com/rom-weaver/rom-weaver/issues/283)) ([c55fc81](https://github.com/rom-weaver/rom-weaver/commit/c55fc8179c8e2410461cfaae8db50cd155c7a111))
* **webapp:** emit external source maps for production bundles ([#292](https://github.com/rom-weaver/rom-weaver/issues/292)) ([f6996f6](https://github.com/rom-weaver/rom-weaver/commit/f6996f6a3641e87cd5e58183922895c583b968c4))
* **webapp:** gate css quality ([#259](https://github.com/rom-weaver/rom-weaver/issues/259)) ([6b49766](https://github.com/rom-weaver/rom-weaver/commit/6b49766a6ed319224352e311c21a0ff93740db3d))
* **webapp:** generate notices during build ([#311](https://github.com/rom-weaver/rom-weaver/issues/311)) ([1e6673d](https://github.com/rom-weaver/rom-weaver/commit/1e6673d4f2064f4dda6872b318e79b1c4fef3c9f))
* **webapp:** link deploys from commit statuses ([#238](https://github.com/rom-weaver/rom-weaver/issues/238)) ([fcd6ed6](https://github.com/rom-weaver/rom-weaver/commit/fcd6ed6140e75e3c11ecad7398b514bfe68a5e8a))
* **webapp:** measure what mobile WebKit actually reserves and commits ([#263](https://github.com/rom-weaver/rom-weaver/issues/263)) ([7db1ae7](https://github.com/rom-weaver/rom-weaver/commit/7db1ae79f7cec8794c82faa838c1ef6ea162a3c8))
* **webapp:** restore audit viewport ([#264](https://github.com/rom-weaver/rom-weaver/issues/264)) ([b059a73](https://github.com/rom-weaver/rom-weaver/commit/b059a73d176b2fbf71c43aa0dc486d223bc024ce))
* **webapp:** share mobile dropdown text size ([#275](https://github.com/rom-weaver/rom-weaver/issues/275)) ([8b801c6](https://github.com/rom-weaver/rom-weaver/commit/8b801c6b18e33b2122683963256dfd6fd7825aca))

## [0.9.0](https://github.com/rom-weaver/rom-weaver/compare/v0.8.0...v0.9.0) (2026-07-26)


### Features

* **wasm:** name the cause when a thread worker fails to load ([#184](https://github.com/rom-weaver/rom-weaver/issues/184)) ([8df0302](https://github.com/rom-weaver/rom-weaver/commit/8df0302fea3f800e7d1750b85e59d013940b7a57))
* **webapp:** add local EmulatorJS smoke test ([#194](https://github.com/rom-weaver/rom-weaver/issues/194)) ([b8623b7](https://github.com/rom-weaver/rom-weaver/commit/b8623b74fcc7e57b751df669aae5501e6ccc5e48))


### Bug Fixes

* **containers:** share the hash budget across concurrently decoded leaves ([#197](https://github.com/rom-weaver/rom-weaver/issues/197)) ([8609751](https://github.com/rom-weaver/rom-weaver/commit/8609751fef4a3a4d3887c2e55b73a9bc099209c0))
* **containers:** stop nod disc reads crossing wasm threads ([#196](https://github.com/rom-weaver/rom-weaver/issues/196)) ([12db144](https://github.com/rom-weaver/rom-weaver/commit/12db144ce0be09e009e50af732c7b156ad0917a3))
* **dx:** detect the WASI SDK in POSIX sh so mise can bootstrap without Node.js ([#193](https://github.com/rom-weaver/rom-weaver/issues/193)) ([e6bf303](https://github.com/rom-weaver/rom-weaver/commit/e6bf303c31699234036deea391a791897a8f6ae1))
* **dx:** install binaryen through the github backend so linux/arm64 can bootstrap ([#199](https://github.com/rom-weaver/rom-weaver/issues/199)) ([cae471b](https://github.com/rom-weaver/rom-weaver/commit/cae471b14df22d1621778ff490aaf6aa82a78ffb))
* **dx:** request rustfmt and clippy with the pinned Rust toolchain ([#195](https://github.com/rom-weaver/rom-weaver/issues/195)) ([a32527f](https://github.com/rom-weaver/rom-weaver/commit/a32527fddd5bd62b91071a4c03479d9fdce30f18))
* **release:** bump the lockfile's local platform package versions ([#186](https://github.com/rom-weaver/rom-weaver/issues/186)) ([03b57a8](https://github.com/rom-weaver/rom-weaver/commit/03b57a8a750e6703ea2d5a045d0e7ac5cf867aea))
* **release:** preserve changelog section boundaries ([#216](https://github.com/rom-weaver/rom-weaver/issues/216)) ([dc06059](https://github.com/rom-weaver/rom-weaver/commit/dc060590c2b99efe277ad9e5f33f36858a08a24a))
* **wasm:** deny warnings in threaded config ([#202](https://github.com/rom-weaver/rom-weaver/issues/202)) ([0e22636](https://github.com/rom-weaver/rom-weaver/commit/0e2263657f79adabec80e5def76218dae99965ea))
* **webapp:** show the configured thread count in the masthead ([#182](https://github.com/rom-weaver/rom-weaver/issues/182)) ([aed4f9c](https://github.com/rom-weaver/rom-weaver/commit/aed4f9c6f6f379757bdf850f5feaab9f3cc92cac))
* **webapp:** skip the gain-control reload when already cross-origin isolated ([#180](https://github.com/rom-weaver/rom-weaver/issues/180)) ([f25e5aa](https://github.com/rom-weaver/rom-weaver/commit/f25e5aaba74959f2f7c8a754f8c997160151c590))


### Performance Improvements

* **ci:** build multi-arch images on native runners instead of QEMU ([#204](https://github.com/rom-weaver/rom-weaver/issues/204)) ([c97f7a5](https://github.com/rom-weaver/rom-weaver/commit/c97f7a5f04d5088935f38d31cc3c5964fede7275))
* **ci:** trim the PR CLI target matrix and speed up Windows builds ([#210](https://github.com/rom-weaver/rom-weaver/issues/210)) ([288a537](https://github.com/rom-weaver/rom-weaver/commit/288a537e157f709bb324b3aa1b3b3b5402d12baf))
* **containers:** read the GameCube FST so RVZ junk detection, improve compression ([#213](https://github.com/rom-weaver/rom-weaver/issues/213)) ([a1c44fb](https://github.com/rom-weaver/rom-weaver/commit/a1c44fb976f8088aacba2cfc669d8caaeaa9233f))
* **dx:** split the pre-commit cargo checks into their own target dirs ([#201](https://github.com/rom-weaver/rom-weaver/issues/201)) ([7bcb164](https://github.com/rom-weaver/rom-weaver/commit/7bcb1647d9e31d5a9eb1577a05b8679068fdcf7f))


### Reverts

* **webapp:** remove the local EmulatorJS smoke test ([#207](https://github.com/rom-weaver/rom-weaver/issues/207)) ([6d89014](https://github.com/rom-weaver/rom-weaver/commit/6d89014731d9e9e0120bdae21437bf5a9c879ce9))


### Documentation

* **ci:** correct the release.yml trigger row ([#187](https://github.com/rom-weaver/rom-weaver/issues/187)) ([72fcecd](https://github.com/rom-weaver/rom-weaver/commit/72fcecd64b70d8c427b96a5c40799651074a8c79))
* **cla:** scope the agreement to the organization and pin signature records ([#214](https://github.com/rom-weaver/rom-weaver/issues/214)) ([5bcd003](https://github.com/rom-weaver/rom-weaver/commit/5bcd00302880e96d20769334509e816cd50af5b4))
* **cli:** use current GHCR image path ([#200](https://github.com/rom-weaver/rom-weaver/issues/200)) ([3644a8e](https://github.com/rom-weaver/rom-weaver/commit/3644a8e199c0ec376ebf5bb24ff89488ce174537))
* **perf:** benchmark against chdman, dolphin-tool, 7zz, and Info-ZIP ([#211](https://github.com/rom-weaver/rom-weaver/issues/211)) ([c887869](https://github.com/rom-weaver/rom-weaver/commit/c887869cc4795aa022b9ee4b3b94309ac1f14214))
* **vendor:** record nod and xdvdfs provenance ([#198](https://github.com/rom-weaver/rom-weaver/issues/198)) ([2e2b151](https://github.com/rom-weaver/rom-weaver/commit/2e2b151bdfe35d87be0d9cfc3f7d669745b59eaf))


<details>
<summary>Internal</summary>


* **deny:** drop the dead rustix and linux-raw-sys license exceptions ([#192](https://github.com/rom-weaver/rom-weaver/issues/192)) ([754980c](https://github.com/rom-weaver/rom-weaver/commit/754980c85821c53e2043c19c6c170fef97214d7a))
* **deps:** bump lucide-react from 1.26.0 to 1.27.0 in /packages/rom-weaver-webapp in the other-webapp group ([#212](https://github.com/rom-weaver/rom-weaver/issues/212)) ([17e1930](https://github.com/rom-weaver/rom-weaver/commit/17e1930b71406a2607301f6d692c6ae90e843f16))
* **docker:** mirror the webapp deploy channels in the image tags ([#188](https://github.com/rom-weaver/rom-weaver/issues/188)) ([1a12be8](https://github.com/rom-weaver/rom-weaver/commit/1a12be880859c195f76a9aa9f6ef41fb924eeb1f))
* **docker:** publish multi-arch images ([#191](https://github.com/rom-weaver/rom-weaver/issues/191)) ([7a51d75](https://github.com/rom-weaver/rom-weaver/commit/7a51d75b0c0b8608bc402dcf5f4c6e3047f60cba))
* **gates:** rename the pull request gates to PR Gates ([#209](https://github.com/rom-weaver/rom-weaver/issues/209)) ([ffbb72e](https://github.com/rom-weaver/rom-weaver/commit/ffbb72e07fd1595949136360a65a82f82c8eb71c))
* **macos:** build Darwin release binaries on the latest macOS runners ([#205](https://github.com/rom-weaver/rom-weaver/issues/205)) ([c901d8d](https://github.com/rom-weaver/rom-weaver/commit/c901d8d94753d1360c4fbde13e0b7eb3345edece)), closes [#181](https://github.com/rom-weaver/rom-weaver/issues/181)
* **pull-request:** merge the CLA and title gates into one workflow ([#190](https://github.com/rom-weaver/rom-weaver/issues/190)) ([ca40bdc](https://github.com/rom-weaver/rom-weaver/commit/ca40bdce0b63cb3b5bb7c0c3ffefbc7b299f7145))
* **release:** attest the release binaries and the webapp tarball ([#189](https://github.com/rom-weaver/rom-weaver/issues/189)) ([69b50e7](https://github.com/rom-weaver/rom-weaver/commit/69b50e74fe4fda23f27772cc8d49921ec0b809bf))
* **release:** open the release pull request on manual dispatch only ([#179](https://github.com/rom-weaver/rom-weaver/issues/179)) ([d2aab43](https://github.com/rom-weaver/rom-weaver/commit/d2aab438ed950a056e1a8dbc75f4d2872440f202))
* **webapp:** sweep 1-16 threads across compress and extract ([#183](https://github.com/rom-weaver/rom-weaver/issues/183)) ([170f359](https://github.com/rom-weaver/rom-weaver/commit/170f359d74c064aa925c041797ab99ab1d60d1a0))

</details>

## [0.8.0](https://github.com/rom-weaver/rom-weaver/compare/v0.7.2...v0.8.0) (2026-07-25)


### Features

* reserve staging checks groups from an early variant plan ([#144](https://github.com/rom-weaver/rom-weaver/issues/144)) ([f5736f1](https://github.com/rom-weaver/rom-weaver/commit/f5736f12c175c2fce6098f5a3d91bced1cf0d858))
* **webapp:** add crawlable workflow routes ([#117](https://github.com/rom-weaver/rom-weaver/issues/117)) ([2b439be](https://github.com/rom-weaver/rom-weaver/commit/2b439be6dc1dda52659a266fd998b96884a14349))
* **webapp:** add SoftwareApplication JSON-LD and noindex beta routes ([#141](https://github.com/rom-weaver/rom-weaver/issues/141)) ([28b026d](https://github.com/rom-weaver/rom-weaver/commit/28b026dc7ca654176969937bedd44cb531615a7f))
* **webapp:** clarify workflow hero copy ([#139](https://github.com/rom-weaver/rom-weaver/issues/139)) ([08b81d8](https://github.com/rom-weaver/rom-weaver/commit/08b81d8c21419562a8761498db6d6806512c357d))
* **webapp:** give the hero upload glyph a lit shuttle bead ([#128](https://github.com/rom-weaver/rom-weaver/issues/128)) ([80ed28d](https://github.com/rom-weaver/rom-weaver/commit/80ed28d497ab25ac9b181fad761499ca102643a4))
* **webapp:** prerender the landing shell in the dev server ([#146](https://github.com/rom-weaver/rom-weaver/issues/146)) ([5be24c7](https://github.com/rom-weaver/rom-weaver/commit/5be24c782269a7047d4caeef79a8db7ca4b54a4b))
* **webapp:** reword workflow hero copy ([#149](https://github.com/rom-weaver/rom-weaver/issues/149)) ([1e16fd4](https://github.com/rom-weaver/rom-weaver/commit/1e16fd466861ea84cb2348a3cb8c875e7b16cbe6))


### Bug Fixes

* **cla:** decode the line-wrapped base64 the contents API returns ([#166](https://github.com/rom-weaver/rom-weaver/issues/166)) ([7aa73ee](https://github.com/rom-weaver/rom-weaver/commit/7aa73ee61bd9206e4dbff80e99cc05c39ad19d32))
* **cli:** remove WASM dead-code warnings ([#164](https://github.com/rom-weaver/rom-weaver/issues/164)) ([cc6d1ae](https://github.com/rom-weaver/rom-weaver/commit/cc6d1ae94a46bedc6ca449cf4ab27767f53beb22))
* **release:** collapse internal changelog notes ([#162](https://github.com/rom-weaver/rom-weaver/issues/162)) ([49fb82c](https://github.com/rom-weaver/rom-weaver/commit/49fb82c3e7504c5c6934f4a723ea781064cc45fd))
* **scripts:** close the remaining gaps from the Bash port ([#177](https://github.com/rom-weaver/rom-weaver/issues/177)) ([02eaeb9](https://github.com/rom-weaver/rom-weaver/commit/02eaeb9ed31377125b39b08188651b11a546e98a))
* **wasm:** fingerprint the tool versions from both streams ([#175](https://github.com/rom-weaver/rom-weaver/issues/175)) ([2527655](https://github.com/rom-weaver/rom-weaver/commit/25276551751faa73840f7d8a47c6d4697a53c548))
* **wasm:** resolve default worker URLs through ?worker&url ([#154](https://github.com/rom-weaver/rom-weaver/issues/154)) ([c842370](https://github.com/rom-weaver/rom-weaver/commit/c8423706a39dbba45dd11c8b2c41a6f6433708da))
* **webapp:** avoid hero ticker reset on mount ([#136](https://github.com/rom-weaver/rom-weaver/issues/136)) ([c8121ab](https://github.com/rom-weaver/rom-weaver/commit/c8121abff92bf5fea174ccbf3087457e93e08fd1))
* **webapp:** keep the hero hover across the first mount ([#150](https://github.com/rom-weaver/rom-weaver/issues/150)) ([982424d](https://github.com/rom-weaver/rom-weaver/commit/982424d2838b7a67aea60f42f6d7274249f41668))
* **webapp:** keep weave progress and download button in view on mobile ([#142](https://github.com/rom-weaver/rom-weaver/issues/142)) ([4a2a4c8](https://github.com/rom-weaver/rom-weaver/commit/4a2a4c8b25af61b52a37ec572b6ad2c336ca2a77))
* **webapp:** replay clicks landed before the first mount ([#161](https://github.com/rom-weaver/rom-weaver/issues/161)) ([80d3a02](https://github.com/rom-weaver/rom-weaver/commit/80d3a02d404b828facd7552e1f49cf75afc55b78))
* **webapp:** stop patch picker resetting to all-selected on every re-render ([#148](https://github.com/rom-weaver/rom-weaver/issues/148)) ([4cfd868](https://github.com/rom-weaver/rom-weaver/commit/4cfd868dde5e107971676f4238e330535264aa45))
* **webapp:** stop tapped elements sticking in hover state ([#129](https://github.com/rom-weaver/rom-weaver/issues/129)) ([7e636e6](https://github.com/rom-weaver/rom-weaver/commit/7e636e618c71a8a08e8776d90c55ba21a7dfc6c4))
* **webapp:** stop the mobile page height from growing during checksumming ([#143](https://github.com/rom-weaver/rom-weaver/issues/143)) ([33e814a](https://github.com/rom-weaver/rom-weaver/commit/33e814a4cc4ca62e72d3c66229cf38a0ceb1ac0d))
* **webapp:** stop the redundant service-worker reload and the reload flash ([#127](https://github.com/rom-weaver/rom-weaver/issues/127)) ([9f07731](https://github.com/rom-weaver/rom-weaver/commit/9f077315be53a41fdadf78ca7bd3b8f73809ac6e))


### Performance Improvements

* **webapp:** coalesce the stranded shared route chunks ([#159](https://github.com/rom-weaver/rom-weaver/issues/159)) ([e501e2e](https://github.com/rom-weaver/rom-weaver/commit/e501e2e763a4fc2559639b9b0825725ac6a087ce))
* **webapp:** defer the settings panel off the entry chunk ([#165](https://github.com/rom-weaver/rom-weaver/issues/165)) ([2b1570c](https://github.com/rom-weaver/rom-weaver/commit/2b1570c2b594fc65c844ee6f42472ff7fdc0adbc))
* **webapp:** prerender the landing shell into index.html ([#134](https://github.com/rom-weaver/rom-weaver/issues/134)) ([db82384](https://github.com/rom-weaver/rom-weaver/commit/db82384efdee708aad0ca3532cd61ec3faa33914))
* **webapp:** split workflow forms into per-route chunks ([#158](https://github.com/rom-weaver/rom-weaver/issues/158)) ([30e3008](https://github.com/rom-weaver/rom-weaver/commit/30e3008220ac0acce3e7bf69de43b9de6469e930))


### Documentation

* **ci:** record how to restore a dropped license/cla status ([#131](https://github.com/rom-weaver/rom-weaver/issues/131)) ([61180b5](https://github.com/rom-weaver/rom-weaver/commit/61180b563ab5edc36dd830147138b1be12e81235))
* clarify and verify documentation ([#124](https://github.com/rom-weaver/rom-weaver/issues/124)) ([a1c0695](https://github.com/rom-weaver/rom-weaver/commit/a1c0695457aad3c7b5a58d4fc5afc5132cda4858))
* **license:** add dual-license terms and CLA ([#108](https://github.com/rom-weaver/rom-weaver/issues/108)) ([8b8aef8](https://github.com/rom-weaver/rom-weaver/commit/8b8aef87c8cdc62ede5854d861800c2545992d1c))
* make the CLI help and guides readable, and verify every claim ([#157](https://github.com/rom-weaver/rom-weaver/issues/157)) ([b4c7170](https://github.com/rom-weaver/rom-weaver/commit/b4c7170c57c7c4763cef133e1d973e2660832d32))
* note translation corrections are welcome ([#137](https://github.com/rom-weaver/rom-weaver/issues/137)) ([5a1f350](https://github.com/rom-weaver/rom-weaver/commit/5a1f350fda6e50016928a1f61fc56aedb5b5d9f1))
* **readme:** explain why rom-weaver exists ([#138](https://github.com/rom-weaver/rom-weaver/issues/138)) ([e7c01e5](https://github.com/rom-weaver/rom-weaver/commit/e7c01e577d716fe85e26a4ff96636fca6ef44e37))


<details>
<summary>Internal</summary>


* **cla:** rewrite the gate in node, rename the check to CLA Status, drop the maintainer exemption ([#167](https://github.com/rom-weaver/rom-weaver/issues/167)) ([2e497f6](https://github.com/rom-weaver/rom-weaver/commit/2e497f68201d4372ea4b957f3902d999e755336a))
* clean up stale Pages previews ([#119](https://github.com/rom-weaver/rom-weaver/issues/119)) ([83174b6](https://github.com/rom-weaver/rom-weaver/commit/83174b67a10c42005fe74d0b497a314591c779d2))
* **commitlint:** raise header-max-length to 150 for grouped dependabot titles ([#122](https://github.com/rom-weaver/rom-weaver/issues/122)) ([b303bb9](https://github.com/rom-weaver/rom-weaver/commit/b303bb982c912034c88f2e83bb343ac39927a66f))
* deduplicate the platform matrix, lint walks, and wasm cache paths ([#155](https://github.com/rom-weaver/rom-weaver/issues/155)) ([f3edc04](https://github.com/rom-weaver/rom-weaver/commit/f3edc0404f75b4ee678042708fdfff433f1aa5ed))
* **dependabot:** auto-merge patch and minor bumps ([#125](https://github.com/rom-weaver/rom-weaver/issues/125)) ([275617a](https://github.com/rom-weaver/rom-weaver/commit/275617afad5d3809a26218ecf394efb7b5531640))
* **deploy:** cut PR preview latency and drop ripgrep from CI ([#151](https://github.com/rom-weaver/rom-weaver/issues/151)) ([6baf151](https://github.com/rom-weaver/rom-weaver/commit/6baf1517569dd99eace7d1b76cc15f826a28c974))
* **deploy:** name deploy environments by hostname ([#126](https://github.com/rom-weaver/rom-weaver/issues/126)) ([bf0b4fd](https://github.com/rom-weaver/rom-weaver/commit/bf0b4fd47a07e4cbc7f0ece58d4f2899606c9007))
* **deploy:** record GitHub deployments per webapp channel ([#120](https://github.com/rom-weaver/rom-weaver/issues/120)) ([ffb1775](https://github.com/rom-weaver/rom-weaver/commit/ffb17756421baaae89f4de67a97bbebda53f61a8))
* **deploy:** serve precompressed wasm brotli via a Pages Function ([#132](https://github.com/rom-weaver/rom-weaver/issues/132)) ([d4c091f](https://github.com/rom-weaver/rom-weaver/commit/d4c091fa9a594536f079d59c67a6985e2ede53c4))
* **deps-dev:** bump @vitejs/plugin-react from 6.0.3 to 6.0.4 in /packages/rom-weaver-webapp in the build-toolchain group across 1 directory ([#110](https://github.com/rom-weaver/rom-weaver/issues/110)) ([d9e3119](https://github.com/rom-weaver/rom-weaver/commit/d9e31190a6b82acdcd296ffe3465853d1cca738f))
* **deps-dev:** bump the linting group across 1 directory with 4 updates ([#111](https://github.com/rom-weaver/rom-weaver/issues/111)) ([eb417fd](https://github.com/rom-weaver/rom-weaver/commit/eb417fd9791de838b07d1c64c77e9f50c29c10ed))
* **deps:** bump cc from 1.3.0 to 1.4.0 in the rust-dependencies group ([#173](https://github.com/rom-weaver/rom-weaver/issues/173)) ([84dbc5f](https://github.com/rom-weaver/rom-weaver/commit/84dbc5fec85475db4440dd326cda7ee78681e658))
* **deps:** bump lru from 0.16.4 to 0.18.1 ([#114](https://github.com/rom-weaver/rom-weaver/issues/114)) ([5332e50](https://github.com/rom-weaver/rom-weaver/commit/5332e50141da38ed5a1b0648f01a7ad63fa0b148))
* **deps:** bump lzma-rust2 from 0.16.5 to 0.17.0 ([#116](https://github.com/rom-weaver/rom-weaver/issues/116)) ([7fdbd1d](https://github.com/rom-weaver/rom-weaver/commit/7fdbd1df96cfffea6005f5900b8c6867a21e2525))
* **deps:** bump the actions group with 2 updates ([#172](https://github.com/rom-weaver/rom-weaver/issues/172)) ([d205dd6](https://github.com/rom-weaver/rom-weaver/commit/d205dd66d830e81d7e52566b405478ba719203ad))
* **deps:** bump the other-webapp group across 1 directory with 6 updates ([#178](https://github.com/rom-weaver/rom-weaver/issues/178)) ([219f604](https://github.com/rom-weaver/rom-weaver/commit/219f60483edd5cc9004a2fb201188ee4afb30411))
* **deps:** bump the other-webapp group in /packages/rom-weaver-webapp with 3 updates ([#112](https://github.com/rom-weaver/rom-weaver/issues/112)) ([7be3873](https://github.com/rom-weaver/rom-weaver/commit/7be38738e0a306a3333e45824d93b30ad383b4be))
* **deps:** bump the react group in /packages/rom-weaver-webapp with 2 updates ([#109](https://github.com/rom-weaver/rom-weaver/issues/109)) ([e55307a](https://github.com/rom-weaver/rom-weaver/commit/e55307ae61a0e90148ee613d35585d24ddb8a34f))
* **deps:** bump the rust-dependencies group with 2 updates ([#113](https://github.com/rom-weaver/rom-weaver/issues/113)) ([78eaf37](https://github.com/rom-weaver/rom-weaver/commit/78eaf3757092dc51cc0eb3c9362d878f0fe0fa09))
* **funding:** add GitHub Sponsors alongside Ko-fi ([#140](https://github.com/rom-weaver/rom-weaver/issues/140)) ([27c58cd](https://github.com/rom-weaver/rom-weaver/commit/27c58cd7307a295f0c91cd82e10579d0b5bac247))
* **gate:** skip plumbing jobs whose inputs did not change ([#160](https://github.com/rom-weaver/rom-weaver/issues/160)) ([91f6f0a](https://github.com/rom-weaver/rom-weaver/commit/91f6f0a51d1be40986e871c4a9d149c0643f0bbc))
* **github:** migrate project ownership ([#118](https://github.com/rom-weaver/rom-weaver/issues/118)) ([4eae3ae](https://github.com/rom-weaver/rom-weaver/commit/4eae3aeb6d975c6dad918414c592e0a75f6f0c84))
* **licenses:** deduplicate the attribution bundle onto hardlinks ([#133](https://github.com/rom-weaver/rom-weaver/issues/133)) ([e959aef](https://github.com/rom-weaver/rom-weaver/commit/e959aef245763ff4142c07d8a9eee033b14ab65c))
* **release:** update the release PR on push to main ([#145](https://github.com/rom-weaver/rom-weaver/issues/145)) ([f3da39b](https://github.com/rom-weaver/rom-weaver/commit/f3da39bd388aea00362942697f2b4858d180bc55))
* replace custom Bash with Node.js ([#168](https://github.com/rom-weaver/rom-weaver/issues/168)) ([97ce500](https://github.com/rom-weaver/rom-weaver/commit/97ce50036332369c25e5088638b2e62e4f69e3e6))
* replace the CLA app with a workflow and drop the preview status ([#163](https://github.com/rom-weaver/rom-weaver/issues/163)) ([85f9131](https://github.com/rom-weaver/rom-weaver/commit/85f913189e045325f33019129f2af2b6699460cd))
* **repo:** move mise config to .config/mise.toml ([#170](https://github.com/rom-weaver/rom-weaver/issues/170)) ([dc8e244](https://github.com/rom-weaver/rom-weaver/commit/dc8e244cd0f37df9fb58818efae5c158b093c64d))
* **repo:** move tool configs into .config/ ([#169](https://github.com/rom-weaver/rom-weaver/issues/169)) ([6cefec6](https://github.com/rom-weaver/rom-weaver/commit/6cefec6cc054221deccff2d57fae01f0d43bc3f4))
* **tooling:** copy the attribution bundle into worktrees and drop a dead vite plugin ([#156](https://github.com/rom-weaver/rom-weaver/issues/156)) ([57847fe](https://github.com/rom-weaver/rom-weaver/commit/57847fe40707cee4fc6ee575255e19e095d4ac00))
* **webapp:** run the WebKit E2E job on macos-15 ([#174](https://github.com/rom-weaver/rom-weaver/issues/174)) ([1b1799b](https://github.com/rom-weaver/rom-weaver/commit/1b1799b01876caf4b8b994485b59ac74bb56fdfe))
* **webapp:** shard the browser test suite across two runners ([#152](https://github.com/rom-weaver/rom-weaver/issues/152)) ([7867473](https://github.com/rom-weaver/rom-weaver/commit/7867473c427979ea7b5c9cb3d0c2a271dbcfabfb))


</details>
## [0.7.2](https://github.com/brandonocasey/rom-weaver/compare/v0.7.1...v0.7.2) (2026-07-23)


### Bug Fixes

* **release:** keep install metadata in sync ([#107](https://github.com/brandonocasey/rom-weaver/issues/107)) ([cd6f3e7](https://github.com/brandonocasey/rom-weaver/commit/cd6f3e727d76633f1a9b97e06103a97e5892a9fc))
* **release:** keep webapp hash abbreviated ([6466d38](https://github.com/brandonocasey/rom-weaver/commit/6466d38473b3c525fdf5cc73bf2122231bfa1b0e))
* **webapp:** fit masthead build line on mobile ([#103](https://github.com/brandonocasey/rom-weaver/issues/103)) ([bef6ee0](https://github.com/brandonocasey/rom-weaver/commit/bef6ee0b56a2dbdbf7b7558a4ef22e0f0a22477f))

## [0.7.1](https://github.com/brandonocasey/rom-weaver/compare/v0.7.0...v0.7.1) (2026-07-23)


### ⚠ BREAKING CHANGES

* **bundle:** reset bundle format to v1
* **cli:** unify arg structs, filter enum, expect/assume tokens
* **webapp:** the React form components' workerThreads prop is now threads.
* rename manifests to bundles

### Features

* **app:** basis-aware chain verification at apply time ([c50fc06](https://github.com/brandonocasey/rom-weaver/commit/c50fc06de47821cee388080a522b3de9c972c1fb))
* **app:** detect bundles by content not filename ([fda5e2f](https://github.com/brandonocasey/rom-weaver/commit/fda5e2f4f728ceea4df1db1098f0490cc4194e35))
* **app:** per-patch basis field in the bundle schema (v2) ([18ac390](https://github.com/brandonocasey/rom-weaver/commit/18ac390b444d91242808af44c2473d41160c7a68))
* **app:** verification planner + patch-validate --plan ([c53d073](https://github.com/brandonocasey/rom-weaver/commit/c53d073ca02f8111d5d925ddbe32df4b4abae8f0))
* **bundle:** preserve metadata on replacement ([a69cf5e](https://github.com/brandonocasey/rom-weaver/commit/a69cf5e97676568e859a862b82c24fafb2ca072f))
* **bundle:** reset bundle format to v1 ([91abe6f](https://github.com/brandonocasey/rom-weaver/commit/91abe6fcca8e424dbc833abcabece54bae19c6f9))
* **cargo:** publish workspace crates ([92135f9](https://github.com/brandonocasey/rom-weaver/commit/92135f9a9da456038eb026e591fe3b042b8a1018))
* **ci:** add pull request preview deployments ([5386f6f](https://github.com/brandonocasey/rom-weaver/commit/5386f6fdf16163de06e48542b051a7e675bcf63f))
* **ci:** cascade webapp deploys down the channel ladder ([521e696](https://github.com/brandonocasey/rom-weaver/commit/521e6960d272efb89bc8d4dbc967885af115e67b))
* **cli:** accept '-' stdin input for checksum and probe ([aedb4cc](https://github.com/brandonocasey/rom-weaver/commit/aedb4ccd78ebafb6053651b085e314d62e44a013))
* **cli:** add --color/--no-color, completions, unify entry ([b88bfba](https://github.com/brandonocasey/rom-weaver/commit/b88bfba5298f3e53e352887b516b3bf3c3f5f583))
* **cli:** add configurable log levels ([13a7775](https://github.com/brandonocasey/rom-weaver/commit/13a77754bfb02fbb621752bfaa1aac2ae3e06950))
* **cli:** add dependency trace flag ([a98891f](https://github.com/brandonocasey/rom-weaver/commit/a98891ffa5f0d32943267c8cb42bc5a94fdc8d50))
* **cli:** add inspect command alias ([#89](https://github.com/brandonocasey/rom-weaver/issues/89)) ([8294a34](https://github.com/brandonocasey/rom-weaver/commit/8294a34f083ef6c6c53061b933b9c9e3ffc4df4e))
* **cli:** add prebuilt install methods ([23a2197](https://github.com/brandonocasey/rom-weaver/commit/23a2197ed6b848d85e1bfec3cf3cda96fcf62c17))
* **cli:** add weave alias for patch apply ([4653c0e](https://github.com/brandonocasey/rom-weaver/commit/4653c0e02102b94830bade3ec515b1529d12d9d4))
* **cli:** build and test full platform matrix ([#99](https://github.com/brandonocasey/rom-weaver/issues/99)) ([c843904](https://github.com/brandonocasey/rom-weaver/commit/c843904cd528c638da42653816ab55dbea7dc8ef))
* **cli:** preflight input and output access ([f757fd9](https://github.com/brandonocasey/rom-weaver/commit/f757fd9bbd8780f1353af1b4232b4f35ecb3ea96))
* **cli:** publish native npm packages ([18544a2](https://github.com/brandonocasey/rom-weaver/commit/18544a27b36306b21a74711c4ab5f40c1d30e204))
* **cli:** unify bundle with apply + schema authoring ([6c088a0](https://github.com/brandonocasey/rom-weaver/commit/6c088a06e64c3a0f5aca53bc4e2dca91292c8339))
* **core:** granular patch check scopes ([636c796](https://github.com/brandonocasey/rom-weaver/commit/636c796e6f9828d2b68c1e92f58c1baa9aa9ba7a))
* **core:** name the path an i/o failure blames ([f442b29](https://github.com/brandonocasey/rom-weaver/commit/f442b29708d9271d4997bb29e7d2c49e4a875317))
* **docker:** publish major series tag from 1.0.0 on ([1bed0f0](https://github.com/brandonocasey/rom-weaver/commit/1bed0f02a7323f335ef9152338b4c5a499f4b309))
* **install:** more install methods, and fix the broken npm one ([#83](https://github.com/brandonocasey/rom-weaver/issues/83)) ([0ddd8dd](https://github.com/brandonocasey/rom-weaver/commit/0ddd8ddf42de8f283ebff16d0335869a5a9dee19))
* **patch:** add editable patch version/author metadata ([a3598e2](https://github.com/brandonocasey/rom-weaver/commit/a3598e23286d093801adb3b34bb47a6e67172c49))
* **patch:** add format-aware preflight ([57c56ba](https://github.com/brandonocasey/rom-weaver/commit/57c56ba5e31b8863e30f4369da4ecb19352d0322))
* **patches:** add typed Solid metadata ([a6bfa29](https://github.com/brandonocasey/rom-weaver/commit/a6bfa29b5c20d23a8acadf2ad33b1440c9e23d97))
* **patches:** auto-detect N64 byte order ([0dc3afd](https://github.com/brandonocasey/rom-weaver/commit/0dc3afdbf735a4926513c1e898d9de9084e78a37))
* **patches:** report normalized whole-file endpoint metadata ([ce4bf9f](https://github.com/brandonocasey/rom-weaver/commit/ce4bf9fc5a0f3a7a4306d758213e7a8e7e7ca4bc))
* **prototype:** add ROM edge cases ([f70e9dc](https://github.com/brandonocasey/rom-weaver/commit/f70e9dcb6fb9ed03d518e4a84fb1ad13d49a5896))
* **prototype:** explore patch layout ([f883ddf](https://github.com/brandonocasey/rom-weaver/commit/f883ddfef47838355a62d242e847afa649e34bfe))
* **react:** add host OPFS ingest ([1576031](https://github.com/brandonocasey/rom-weaver/commit/1576031c42fba1ef0747f87b09f9349657fc9281))
* **react:** add license attribution to settings dialog ([c028a0b](https://github.com/brandonocasey/rom-weaver/commit/c028a0b6454b213bc4ee59cfba0f651a4c6efccf))
* **react:** add mobile-forward webapp ([f75cbc6](https://github.com/brandonocasey/rom-weaver/commit/f75cbc6b3ca3d649dc91428a51a6d3baa864b6e0))
* **react:** author basis select + basis frozen into bundle exports ([d910b63](https://github.com/brandonocasey/rom-weaver/commit/d910b63195deb48833d8cb955cd5eb65c3240a62))
* **react:** bundle-edit mode gates authoring behind an explicit editor ([78dbf07](https://github.com/brandonocasey/rom-weaver/commit/78dbf07c3c0751c0ef879bbb5f3105c05b7b3b47))
* **react:** bytes field in patch verification and slotted expected-rom look ([c13a95c](https://github.com/brandonocasey/rom-weaver/commit/c13a95c9241b872349dae7765acefe8ffc80c8db))
* **react:** chain verdict chips + one-click order fix ([eb5e0e0](https://github.com/brandonocasey/rom-weaver/commit/eb5e0e08d7f3c7413037221d6c82428985aaeb85))
* **react:** content-probe non-canonical bundle json on drop ([19c3b79](https://github.com/brandonocasey/rom-weaver/commit/19c3b7913580881d8af1389137c7e5845e2d8849))
* **react:** edit patch name and description inline on the card in bundle-edit mode ([e3983e8](https://github.com/brandonocasey/rom-weaver/commit/e3983e8325f4c09463efff0d1907342130e58b73))
* **react:** fell-line drop-zone hero ([0099b8b](https://github.com/brandonocasey/rom-weaver/commit/0099b8bf3bc87613e84362b34f4b5170dc5149cd))
* **react:** format-aware bundle export action label ([a8ec95a](https://github.com/brandonocasey/rom-weaver/commit/a8ec95a6ae9fc588d5ee6727bac59d41a6202432))
* **react:** improve patch reorder controls ([017affa](https://github.com/brandonocasey/rom-weaver/commit/017affa71006314052a5e566ebba6af8410a8cd4))
* **react:** localize chain verification chrome + disc-track actuals fix ([3a92e34](https://github.com/brandonocasey/rom-weaver/commit/3a92e3461e1a62f10d7bda5c28b17e824ec99256))
* **react:** make manifest export opt-in ([9b3fa3a](https://github.com/brandonocasey/rom-weaver/commit/9b3fa3a4b5dd5e98d84981ea77a13237758ff435))
* **react:** mark rom rows from the chain-input patch's own checks ([a440db1](https://github.com/brandonocasey/rom-weaver/commit/a440db1914d2bb73b2d211af3461a5aca69b8346))
* **react:** move patch card actions into a three-dot menu ([241b069](https://github.com/brandonocasey/rom-weaver/commit/241b06929127a7855819d770eabda69415fd1daf))
* **react:** pin output step and slim dock on mobile ([143ac41](https://github.com/brandonocasey/rom-weaver/commit/143ac412b9ce205a56dd17db87aa28541f0ef11d))
* **react:** plan-driven output verification line ([33fc898](https://github.com/brandonocasey/rom-weaver/commit/33fc89824091ed6764830be1b5937de03fffa979))
* **react:** plan-fed ROM Expected group + base-conflict notice ([e03b363](https://github.com/brandonocasey/rom-weaver/commit/e03b363771a3c8decc568e38d1142ac01b8273f7))
* **react:** plan-mode chain validation ([0ec8365](https://github.com/brandonocasey/rom-weaver/commit/0ec8365b27ea237e8d0ab00607353195ff94bca0))
* **react:** refine responsive apply workflow ([92fd5b3](https://github.com/brandonocasey/rom-weaver/commit/92fd5b3b8840870a3d6be9ff86fef6c136e08e45))
* **react:** remove report-issue button from log dialog ([2a6630d](https://github.com/brandonocasey/rom-weaver/commit/2a6630d1f49819fdd07ce311a53193aaf343b36e))
* **react:** rename apply workflow to weave ([bd22716](https://github.com/brandonocasey/rom-weaver/commit/bd22716bfa6c9a5cb486cd633d72c83c2a39d8af))
* **react:** rename the apply tab to weave with bundle-forward hero copy ([24aa367](https://github.com/brandonocasey/rom-weaver/commit/24aa36780dea3f2f204661410f869b4fc7f06d30))
* **react:** show bundle package as apply options readout ([e24b0a3](https://github.com/brandonocasey/rom-weaver/commit/e24b0a3094ad1cc7d4400313ffbf5b1ebf95b810))
* **react:** show bundle package dropdown in output options synced to settings ([0a5a25b](https://github.com/brandonocasey/rom-weaver/commit/0a5a25b5672cc97a8df60cf4c95badf242880351))
* **react:** show card-like ghost steps on desktop ([0f3aef9](https://github.com/brandonocasey/rom-weaver/commit/0f3aef9a748e9920c404b8f6b8b3f1726cff3ea7))
* **react:** structured fault well for failed patch validation ([b91e3ce](https://github.com/brandonocasey/rom-weaver/commit/b91e3ce8f9286e5b43c3cc89662364e8febcc780))
* **react:** unify header chrome and drop footer ([108abbb](https://github.com/brandonocasey/rom-weaver/commit/108abbb1c8545bd729143e68c000a0ecdcfd19ee))
* **react:** unify patch checks into one editable drawer, drop bundle-author mode ([00fa1fa](https://github.com/brandonocasey/rom-weaver/commit/00fa1fa4b28dd688556c1a5913ccc9b3643b1bc9))
* **react:** unify patch meta control slot ([05dd16b](https://github.com/brandonocasey/rom-weaver/commit/05dd16bdc012af797d8a455989e679f603f4db50))
* **react:** verify entered patch checks against the ROM ([53699a8](https://github.com/brandonocasey/rom-weaver/commit/53699a8150bd50b00142cc51c9ff5479e3af1eab))
* rename manifests to bundles ([d77b897](https://github.com/brandonocasey/rom-weaver/commit/d77b8971097f3fe74c76689283db206157e5887e))
* **wasm:** forward configurable log levels ([8dc45c2](https://github.com/brandonocasey/rom-weaver/commit/8dc45c223b8718b6c73e4a58cf6238ff4a8c1c10))
* **wasm:** raise linear memory ceiling to 4gib ([2ada45c](https://github.com/brandonocasey/rom-weaver/commit/2ada45c51a9111275dcbbc6327dfe7ec71c51c5c))
* **webapp:** add create sample assets ([#63](https://github.com/brandonocasey/rom-weaver/issues/63)) ([5843528](https://github.com/brandonocasey/rom-weaver/commit/5843528b840ae0eeb136c45dd3a2213ab1726608))
* **webapp:** add first weave demo ([fdf0b2e](https://github.com/brandonocasey/rom-weaver/commit/fdf0b2e3aa72c461d72a11eba25c6df5cbc16ee5))
* **webapp:** adopt renamed CLI arg wire fields ([3a350b7](https://github.com/brandonocasey/rom-weaver/commit/3a350b77b4e18464d6c13f0d6dedd85df425c59e))
* **webapp:** channel identity + selectable accent themes ([b0b510e](https://github.com/brandonocasey/rom-weaver/commit/b0b510ef486aca5746959e6c9baaefb260509263))
* **webapp:** clarify patch preflight ([10f84eb](https://github.com/brandonocasey/rom-weaver/commit/10f84eb6fbcfacaace9671678e9fd1ffe16f5a2a))
* **webapp:** improve patch selection dialog ([394b180](https://github.com/brandonocasey/rom-weaver/commit/394b180887a0ce48144fac8b43db067e9cb09e5a))
* **webapp:** re-dye the logo per accent and per-channel app icons ([e704e68](https://github.com/brandonocasey/rom-weaver/commit/e704e681fa988ad88fea0856385b7ddc371b8ef1))
* **webapp:** redirect www to the bare apex ([7175fe6](https://github.com/brandonocasey/rom-weaver/commit/7175fe6e0b6428d69c874919a9f1bc78195ad2f9))
* **webapp:** relabel donate link as tip ([c4aa94f](https://github.com/brandonocasey/rom-weaver/commit/c4aa94f836214b7919ec6894c3b322362c172e08))
* **webapp:** replace a patch from an archive ([a9e9049](https://github.com/brandonocasey/rom-weaver/commit/a9e9049cddffc13d3e1fecc638bd18cf503ba2e3))
* **webapp:** show accent colours as swatches, drop the channel URL override ([1aaf26b](https://github.com/brandonocasey/rom-weaver/commit/1aaf26b2d3f4bb19d5dbcbba8176f80cd3892a13))
* **webapp:** virtualize log dialog trace list ([4f34205](https://github.com/brandonocasey/rom-weaver/commit/4f3420583635310348982440bba78414c1c2aac9))
* **webapp:** warn on doubled output extension ([f1bea83](https://github.com/brandonocasey/rom-weaver/commit/f1bea83f8bd210593cac833eb8ad2c810eb394eb))


### Bug Fixes

* **app:** gate bundle entry outputChecks to chain-prefix selections ([567ed81](https://github.com/brandonocasey/rom-weaver/commit/567ed810f4548d3eb21bc5589c362350196b9702))
* **app:** verify no-evidence patches against base ([dd5668a](https://github.com/brandonocasey/rom-weaver/commit/dd5668a0aee7e7a15f819d77a03b33b62b99be2e))
* **bundle:** host schema $id on github pages ([e5be829](https://github.com/brandonocasey/rom-weaver/commit/e5be829b90a3ae91f97674f57825eb373ee892a6))
* **bundle:** point schema $id at rom-weaver.com ([4ada54f](https://github.com/brandonocasey/rom-weaver/commit/4ada54f39b3b3a9dd0abaeefc24719d7cf02f3eb))
* **cargo:** make workspace crates publishable ([#24](https://github.com/brandonocasey/rom-weaver/issues/24)) ([1b87942](https://github.com/brandonocasey/rom-weaver/commit/1b87942e00734c0caba0f5b6da79984f59682b27))
* **cargo:** restore xdvdfs dev-dependencies dropped by publish metadata ([8d75a39](https://github.com/brandonocasey/rom-weaver/commit/8d75a39892d2e392576a84d14e3a9338daae10a5))
* **chd:** bound split checksum workers ([2e95883](https://github.com/brandonocasey/rom-weaver/commit/2e9588368f8985bf5909c89b1b85454c88703711))
* **checksum:** corroborate snes copier header detection ([5a12cbe](https://github.com/brandonocasey/rom-weaver/commit/5a12cbe7daa76bb1ea2a4a4b5b495bc15c8a4bee))
* **ci:** build CLI image for Rust changes ([#97](https://github.com/brandonocasey/rom-weaver/issues/97)) ([b39e8d0](https://github.com/brandonocasey/rom-weaver/commit/b39e8d078bac8ba84171073f09fcbf2079ee82fb))
* **ci:** drop --offline from third-party license metadata ([535299b](https://github.com/brandonocasey/rom-weaver/commit/535299bd0bff24197574506a729c300f6e7212c0))
* **ci:** let the Rust gate cancel with the run instead of failing ([#60](https://github.com/brandonocasey/rom-weaver/issues/60)) ([437353b](https://github.com/brandonocasey/rom-weaver/commit/437353b61dbe9dd3fa1e9f5feff46a4bc14e62f4))
* **ci:** match cloudflare already-exists error code 8000002 ([a990607](https://github.com/brandonocasey/rom-weaver/commit/a990607822db4ac395773590a6f18d63158b5e3a))
* **ci:** repair the pipeline from toolchain provisioning through e2e ([#13](https://github.com/brandonocasey/rom-weaver/issues/13)) ([670adab](https://github.com/brandonocasey/rom-weaver/commit/670adabbe297fe97050d8b1282df12b4f7dfcf26))
* **ci:** resolve Windows CLI binaries ([354adc7](https://github.com/brandonocasey/rom-weaver/commit/354adc776be41c57883edba2fe5ef10002a0b29d))
* **ci:** unbreak npm ci and the release workflow's pre-checkout gh calls ([#31](https://github.com/brandonocasey/rom-weaver/issues/31)) ([e945c2a](https://github.com/brandonocasey/rom-weaver/commit/e945c2abcb5822f4149720cf617b5e53560d4beb))
* **ci:** use cross-spawn for npm publishing ([cfc1e9b](https://github.com/brandonocasey/rom-weaver/commit/cfc1e9b3d6a0773ff62a6551ddf0236b022ed87d))
* **ci:** use npm.cmd on Windows ([0edab6a](https://github.com/brandonocasey/rom-weaver/commit/0edab6ab1fce39f2c3c59ffbba1906386e078c03))
* **cli:** align smoke and man packaging ([4a1ab01](https://github.com/brandonocasey/rom-weaver/commit/4a1ab0169dca3aea826063e9ada45cbdfebe5726))
* **cli:** migrate remaining wasm payloads, scripts, and expect/assume edges ([4ad7de3](https://github.com/brandonocasey/rom-weaver/commit/4ad7de386a480fc7a50493d83d08a85bf1e5ba19))
* **cli:** reject patch output aliases ([d4cf798](https://github.com/brandonocasey/rom-weaver/commit/d4cf798b6e1d71dc2750cd675af180b7b5e8357d))
* **cli:** silence bundle context warning ([7b53012](https://github.com/brandonocasey/rom-weaver/commit/7b53012a95ffdda842668f0077ad35a34aaf8cc5))
* **cli:** update user-facing strings that named removed flags ([5a9e7e2](https://github.com/brandonocasey/rom-weaver/commit/5a9e7e2bf165fac677934c5dd277093b82111375))
* **config:** exclude vendored rust from fmt gate ([9f38de5](https://github.com/brandonocasey/rom-weaver/commit/9f38de516089297565e78a52af0f02845240fec8))
* **containers:** make extraction transactional ([abf0c6e](https://github.com/brandonocasey/rom-weaver/commit/abf0c6e10c6bd0542935337f512031d654c88ef8))
* **core:** report compression worker panics ([ba2d92d](https://github.com/brandonocasey/rom-weaver/commit/ba2d92d2aab783b2a432735467f19b8daf125238))
* **deps:** restore vendor submodule gitlinks ([6c737be](https://github.com/brandonocasey/rom-weaver/commit/6c737be0f3efe28be79086b9c3f62e8d9d3364f4))
* **docker:** let the CLI image run as any --user ([7d01bec](https://github.com/brandonocasey/rom-weaver/commit/7d01beccef74ae0cf6ca790755fe4b0a9340d4a2))
* **docker:** make the build caches actually cache ([#46](https://github.com/brandonocasey/rom-weaver/issues/46)) ([c0f913b](https://github.com/brandonocasey/rom-weaver/commit/c0f913b129bed0c3be8140d4c3e5b6c69c893795))
* **docker:** set pipefail for piped builder RUNs ([e42bc80](https://github.com/brandonocasey/rom-weaver/commit/e42bc80b1d8e17b51093720956eb7aa051bbef6a))
* **docs:** stop doctoc rewriting non-markdown files ([e3f09b2](https://github.com/brandonocasey/rom-weaver/commit/e3f09b2cf2d12f40c2b337ba923a87280d4ab0be))
* **e2e:** pass inputs with explicit flags ([5c58a6c](https://github.com/brandonocasey/rom-weaver/commit/5c58a6cf1ccee2f8ecb492520f2392a549ff6f4c))
* **gdrom:** harden ISO writer layout ([e4b34cd](https://github.com/brandonocasey/rom-weaver/commit/e4b34cd5843b434fc9efd5c4c38c5ec4211a7572))
* **libarchive:** relay 7z LZMA2 MT progress while a drain waits on a worker ([#61](https://github.com/brandonocasey/rom-weaver/issues/61)) ([2dd0011](https://github.com/brandonocasey/rom-weaver/commit/2dd0011c6f157fb4805f1b85e036dd85e801e8a0))
* **metadata:** normalize author name ([2464b90](https://github.com/brandonocasey/rom-weaver/commit/2464b905a72a68c4a3ff556da1e670c54e54cc8f))
* **nod:** resync vendored fork with upstream, dropping read-on-main ([3b982cf](https://github.com/brandonocasey/rom-weaver/commit/3b982cfbcc0af1148a2b6ef054307a84af9465d4))
* **prototype:** refine narrow layout ([73e3605](https://github.com/brandonocasey/rom-weaver/commit/73e360536cd4955de3fa4f0f3e86688dc25ef9de))
* **pwa:** serialize COEP mode hydration ([2d25aeb](https://github.com/brandonocasey/rom-weaver/commit/2d25aebd81ea60d469977a6bb6b5a7c7a864e238))
* **react:** anchor update banner to measured dock height ([440839a](https://github.com/brandonocasey/rom-weaver/commit/440839a2ee26f58fc458546b73082a26188dbe79))
* **react:** avoid dead iOS save fallback ([aac1aea](https://github.com/brandonocasey/rom-weaver/commit/aac1aea1984dab3fad75db3b1cb944b05283c774))
* **react:** clarify output header mode ([c52cb5d](https://github.com/brandonocasey/rom-weaver/commit/c52cb5d7de3da274117c4903f0a6a541e86c0509))
* **react:** cluster mobile masthead tools, 44px touch targets ([a814786](https://github.com/brandonocasey/rom-weaver/commit/a81478602ae3b1d29f4e95ee1ae163fc6c3de4a0))
* **react:** commit pointer reorders reliably ([c711442](https://github.com/brandonocasey/rom-weaver/commit/c7114429786fe3c1f00584bae55b0e75d020de83))
* **react:** drop empty patch options drawers outside bundle-edit mode ([cebc6a4](https://github.com/brandonocasey/rom-weaver/commit/cebc6a43b0324f394f5dcd56a8f5e00b98d4077e))
* **react:** flatten hero drop-zone crossfade on tab switch ([b2f4785](https://github.com/brandonocasey/rom-weaver/commit/b2f4785b68aa0e77826caeca5b1346a65b56ed82))
* **react:** harden runner lifecycle ([e66bddc](https://github.com/brandonocasey/rom-weaver/commit/e66bddc78c03fd8a9a5a6792fa1ad6fdaf21539f))
* **react:** header pin on the meta line, themed check add/remove, edits re-verify ([4dd65fc](https://github.com/brandonocasey/rom-weaver/commit/4dd65fcab94cf0645118f2f01fd9a674f05e0c91))
* **react:** hide internal operations scratch dir from surfaced paths ([b6621b8](https://github.com/brandonocasey/rom-weaver/commit/b6621b8a579727aba89497757c360f29020ac2f1))
* **react:** inset checks chip and hint from frame ([163d786](https://github.com/brandonocasey/rom-weaver/commit/163d786eb936626dd8c504f10685221303ce2f02))
* **react:** isolate ios wasm workers ([46538f4](https://github.com/brandonocasey/rom-weaver/commit/46538f41eb4da37e22ed84e031e3491f414daf32))
* **react:** isolate runtime output lifetimes ([3b8faae](https://github.com/brandonocasey/rom-weaver/commit/3b8faaed3556aeaf98bf4cb1f98fd38c94b413b0))
* **react:** keep mobile update toast in flow ([652ed93](https://github.com/brandonocasey/rom-weaver/commit/652ed93d4eee72fabb732dcb2e37b0f605232fc5))
* **react:** keep staged patch names visible ([4edde8f](https://github.com/brandonocasey/rom-weaver/commit/4edde8fd7dda169b2340fb7288f5bd5b8ac53858))
* **react:** label bundle action format ([961c9db](https://github.com/brandonocasey/rom-weaver/commit/961c9db1a81256ef5bf6ecfefbcb90835cf48a88))
* **react:** ladder down configured shared-memory max ([78477c1](https://github.com/brandonocasey/rom-weaver/commit/78477c18c3c36fd6f6f88a3cf7e28707858db0b7))
* **react:** limit quota error context ([25acbc0](https://github.com/brandonocasey/rom-weaver/commit/25acbc032af3d979a32956b3caf90bb73050ee4a))
* **react:** match paired BYTES check seam to row edges ([6dd6904](https://github.com/brandonocasey/rom-weaver/commit/6dd690436e028f601fd675998b66bfe2e7c2e995))
* **react:** meet WCAG 2.2 target-size + contrast in patch UI ([366ced3](https://github.com/brandonocasey/rom-weaver/commit/366ced3b8a8e1e8167504bd5d6ac16c89eb0fb89))
* **react:** move mobile nav to masthead ([cf21be1](https://github.com/brandonocasey/rom-weaver/commit/cf21be1b6979e6267786b6998505b9d4d07b7f7e))
* **react:** move Select all toolbar to bottom of patch-select modal ([07c52f3](https://github.com/brandonocasey/rom-weaver/commit/07c52f3f9055c27f72319ac7f1d140892448f367))
* **react:** own OPFS-backed source lifetimes ([51ad4f5](https://github.com/brandonocasey/rom-weaver/commit/51ad4f55a76851f8884e262833cc54d164ed2959))
* **react:** pair short expected-rom check rows like the resolved card ([bfa7f40](https://github.com/brandonocasey/rom-weaver/commit/bfa7f4099520add533c51f348a2096274de2f6a2))
* **react:** polish pinned output step and output-name alignment ([a7d3267](https://github.com/brandonocasey/rom-weaver/commit/a7d326752b9201ec1d469a021432a27ddca98535))
* **react:** preserve staged source identity ([7861299](https://github.com/brandonocasey/rom-weaver/commit/7861299a2a4b3e6029fabdc55d3f33a95cc8737a))
* **react:** reconcile strict lint rebase ([367ae8b](https://github.com/brandonocasey/rom-weaver/commit/367ae8ba6de1ce99708862fc1550f06d4bb2c2d2))
* **react:** rename output for enabled patches ([467f96e](https://github.com/brandonocasey/rom-weaver/commit/467f96e9a39c6a6adb06a6683d75f34f4063e2ec))
* **react:** report active extraction time ([99d5400](https://github.com/brandonocasey/rom-weaver/commit/99d5400ef31fe18e96f7aa7106803082983e7c76))
* **react:** satisfy biome defaults ([73c916b](https://github.com/brandonocasey/rom-weaver/commit/73c916b7f6eea0575012193441cbec912ad0e2c9))
* **react:** satisfy strict lint checks ([b0fb057](https://github.com/brandonocasey/rom-weaver/commit/b0fb05736c8f3dd54d76653013796207b6aa6fcc))
* **react:** serialize apply drop routing ([1f4f008](https://github.com/brandonocasey/rom-weaver/commit/1f4f008970ea9e3959e2e8d13fe9bdce2711bf73))
* **react:** share the url hash between the tab router and bundle-edit mode ([881462e](https://github.com/brandonocasey/rom-weaver/commit/881462e9b52e1b34c5f00c80020b012311926d71))
* **react:** sharpen weave hero copy to decompressed-rom + download framing ([0c5df9e](https://github.com/brandonocasey/rom-weaver/commit/0c5df9e547a553f78fa2fca52866e1622b302b17))
* **react:** shorten build version display ([baac954](https://github.com/brandonocasey/rom-weaver/commit/baac954c707ccaba15858e290128fbd1813d0b85))
* **react:** show extract chain for bundle inputs ([29297e8](https://github.com/brandonocasey/rom-weaver/commit/29297e874c2872a090802fdbd3fbff9cb021af77))
* **react:** stop ios lag and view-transition flicker ([5b5b6fb](https://github.com/brandonocasey/rom-weaver/commit/5b5b6fbb2c2342b5c8899d6d69c042c03989293a))
* **react:** stop wiping shared OPFS storage ([2dcad83](https://github.com/brandonocasey/rom-weaver/commit/2dcad8380475765b34de6e4d2729595a6fb15bd5))
* **react:** strip operations scratch dir from patch selection breadcrumbs ([d0f024e](https://github.com/brandonocasey/rom-weaver/commit/d0f024e49bb903b3dd50da3c55ba073dc5713aab))
* **react:** unify form control text size on ios ([a78e69e](https://github.com/brandonocasey/rom-weaver/commit/a78e69e72c86823ca4b3cc44cd2ed804140ce3db))
* **react:** update project links ([1b0c597](https://github.com/brandonocasey/rom-weaver/commit/1b0c5978876e3a25f4568d2a6f934efbb27abea2))
* **react:** use server.ws for vite hmr options ([3a4d11b](https://github.com/brandonocasey/rom-weaver/commit/3a4d11b6f99e294848a59169fe663b83c1f2f8a5))
* **react:** widen single patch card ([34233f0](https://github.com/brandonocasey/rom-weaver/commit/34233f03cbf396320232188b143ed358d2594dad))
* **release:** aggregate prerelease changelogs ([#22](https://github.com/brandonocasey/rom-weaver/issues/22)) ([421618f](https://github.com/brandonocasey/rom-weaver/commit/421618f8df984ce87baf8f3d46c47a0bf1947821))
* **release:** build Homebrew checksums from artifacts ([bfbe91f](https://github.com/brandonocasey/rom-weaver/commit/bfbe91fbc2a49f4e13dfc57f3d88957aa2b3476e))
* **release:** download draft checksums ([c8202a1](https://github.com/brandonocasey/rom-weaver/commit/c8202a1853b2ba5fc3f37f2164e0fac19897217e))
* **release:** gate npm publishes on dry runs ([#94](https://github.com/brandonocasey/rom-weaver/issues/94)) ([5c2bcad](https://github.com/brandonocasey/rom-weaver/commit/5c2bcad4602b7823da72d9c4e8d35d7706437132))
* **release:** keep prereleases off latest for npm and docker ([651c1ac](https://github.com/brandonocasey/rom-weaver/commit/651c1ac78c066a4f9607eef7891dcd6dc073a35d))
* **release:** keep release PRs current ([#92](https://github.com/brandonocasey/rom-weaver/issues/92)) ([9d6bcbc](https://github.com/brandonocasey/rom-weaver/commit/9d6bcbc70ef623ed462a6234fe58a7098c8cebea))
* **release:** keep webapp archives raw ([#73](https://github.com/brandonocasey/rom-weaver/issues/73)) ([c1f62b8](https://github.com/brandonocasey/rom-weaver/commit/c1f62b8064add58ce5af93c348836c47d3c65ead))
* **release:** name the prerelease channel beta everywhere ([401c105](https://github.com/brandonocasey/rom-weaver/commit/401c105312c80b75180cc7b3f51952cb5ac951e3))
* **release:** resolve draft release by tag ([959b044](https://github.com/brandonocasey/rom-weaver/commit/959b044685ad9d702ebc49673fd68b2da0b8490a))
* **release:** retry draft checksum discovery ([dd61c61](https://github.com/brandonocasey/rom-weaver/commit/dd61c61d851cd810723ff1cd68147065731d44aa))
* resolve open CodeQL security alerts ([#29](https://github.com/brandonocasey/rom-weaver/issues/29)) ([43f49fd](https://github.com/brandonocasey/rom-weaver/commit/43f49fde351149c8f201f426754717c2152dadbf))
* **rust:** remove lint suppression debt ([6064640](https://github.com/brandonocasey/rom-weaver/commit/6064640cc3e216bca51a28323b3c6de5ba62d733))
* **screenshots:** align captures with 0.7.0 ([d2ea1a8](https://github.com/brandonocasey/rom-weaver/commit/d2ea1a8e18dccbb994dfda682cdc0e260f56a7f4))
* **tests:** replace the corrupt raw32.chd fixture ([#86](https://github.com/brandonocasey/rom-weaver/issues/86)) ([87b4ad4](https://github.com/brandonocasey/rom-weaver/commit/87b4ad418d224e69b02e6fea569fe538b31f01ec))
* **vendor:** repair vendored test targets exposed by workspace membership ([12c6b91](https://github.com/brandonocasey/rom-weaver/commit/12c6b91f1d06f4582b8cc22c5f5bba9d64046ec3))
* **wasm:** add multi-select host import ([c624824](https://github.com/brandonocasey/rom-weaver/commit/c6248245b4d3a065c5ec17f7215efdefaba7a1c9))
* **webapp:** align log header controls ([6e5ae23](https://github.com/brandonocasey/rom-weaver/commit/6e5ae2350be5e9d7f2bd17edc2d99647227d93ac))
* **webapp:** cancel pending-drop timers on unmount ([#49](https://github.com/brandonocasey/rom-weaver/issues/49)) ([aba587d](https://github.com/brandonocasey/rom-weaver/commit/aba587d0e1541d8da5722740ecfa4d37748a31fa))
* **webapp:** compress the generated service worker ([abfb014](https://github.com/brandonocasey/rom-weaver/commit/abfb0149084d68d565201509b8471e864236065d))
* **webapp:** default an unset build channel to prod ([#88](https://github.com/brandonocasey/rom-weaver/issues/88)) ([d7bc700](https://github.com/brandonocasey/rom-weaver/commit/d7bc70037ac184b8e8de282ffd4f7195cda64d0a))
* **webapp:** derive nested thread worker URL from the worker's own script ([#30](https://github.com/brandonocasey/rom-weaver/issues/30)) ([e04e8fd](https://github.com/brandonocasey/rom-weaver/commit/e04e8fd2e6ebc1e2d9c1dea36b73c7a22bbe1d55))
* **webapp:** drop CNAME from the static asset copy list ([3e0ab2e](https://github.com/brandonocasey/rom-weaver/commit/3e0ab2e75bd92022998f8d42f542b949bccc0d60))
* **webapp:** emit gzip siblings alongside brotli ([5fd2e07](https://github.com/brandonocasey/rom-weaver/commit/5fd2e07db1e33800614429de6193c9e6e3e716b9))
* **webapp:** group discs during staging ([c583163](https://github.com/brandonocasey/rom-weaver/commit/c583163a89d7a051984e43052ecd0edc3289d6f5))
* **webapp:** keep chained patch verdicts through readiness ([0825c43](https://github.com/brandonocasey/rom-weaver/commit/0825c43e835bba48b272e2781238a19560be997f))
* **webapp:** keep log actions right aligned ([5b80433](https://github.com/brandonocasey/rom-weaver/commit/5b80433ea55d64316c4e038f5dad67628f30e552))
* **webapp:** keep progress cancel off the bar on phones ([334e703](https://github.com/brandonocasey/rom-weaver/commit/334e7033d532c8253b8fa9df16a66ca206f7c891))
* **webapp:** move disc checksum timing ([3a957ad](https://github.com/brandonocasey/rom-weaver/commit/3a957adf6fe5d19952513ba8ec2cff793b988da4))
* **webapp:** patch brace-expansion DoS advisories ([e7be870](https://github.com/brandonocasey/rom-weaver/commit/e7be87020f941bf6379502b0d2ddb2879517bf9d))
* **webapp:** preserve patchless output extension ([82ddaf9](https://github.com/brandonocasey/rom-weaver/commit/82ddaf92fbb769a8c506b7356257b8a792224e74))
* **webapp:** preserve staging fallbacks ([37c7847](https://github.com/brandonocasey/rom-weaver/commit/37c7847b7fd7abccfd1b114c0fd7afe8436dd3ae))
* **webapp:** prevent duplicate validation ([c2d4326](https://github.com/brandonocasey/rom-weaver/commit/c2d43264cf857a7508d90591fe96100546b8e875))
* **webapp:** regenerate first-weave sample at bundle v1 ([f7948b0](https://github.com/brandonocasey/rom-weaver/commit/f7948b009bacb08d71bac841db5138e6b82d5549))
* **webapp:** restore Create tab label ([1219dbe](https://github.com/brandonocasey/rom-weaver/commit/1219dbe39a73298e423cbc7b44c6817881824985))
* **webapp:** retire stale download when new files are dropped ([bc83d2f](https://github.com/brandonocasey/rom-weaver/commit/bc83d2fe63ce13051140398587793e4ea92e1eb7))
* **webapp:** retry OPFS removal while a handle is closing ([59644dc](https://github.com/brandonocasey/rom-weaver/commit/59644dc2d657fc6c290845866ebfb2cd453d9060))
* **webapp:** retry timed out E2E runs ([#95](https://github.com/brandonocasey/rom-weaver/issues/95)) ([f1023fd](https://github.com/brandonocasey/rom-weaver/commit/f1023fd3491d200834f23b3b3cd21aaf2ef2982a))
* **webapp:** settle bundle verification ([fa57fa9](https://github.com/brandonocasey/rom-weaver/commit/fa57fa98cdda27c1bb8ac46be270039f78bb167c))
* **webapp:** show extracted files in drawer ([5b41a02](https://github.com/brandonocasey/rom-weaver/commit/5b41a0289724554903e22f31f16a115e8a3b551d))
* **webapp:** stack create sources and seat the swap hinge ([b5788ca](https://github.com/brandonocasey/rom-weaver/commit/b5788cad01d2d054873ee188afb08ee69a7049df))
* **webapp:** trace page-wide file drops ([8c68498](https://github.com/brandonocasey/rom-weaver/commit/8c68498a8450f393457121fa7a46e72b0ed15370))


### Performance Improvements

* **app:** batch independent patch validation into one wasm call ([c5a7063](https://github.com/brandonocasey/rom-weaver/commit/c5a7063a354a5876aa774cc34832ea1dd2ad46c1))
* **app:** skip container probe cascade for identified patch entries ([da5bd83](https://github.com/brandonocasey/rom-weaver/commit/da5bd8333f0fc65fa4c3f9cb280ee012de5a4c4c))
* browser webapp speedups ([#100](https://github.com/brandonocasey/rom-weaver/issues/100)) ([746f206](https://github.com/brandonocasey/rom-weaver/commit/746f2061fcf8aaa5f876beb6e7762f65553b9294))
* **ci:** cache nightly wasm artifact ([3d8c290](https://github.com/brandonocasey/rom-weaver/commit/3d8c2900a632608bfb334fccddedaecacc682300))
* **ci:** shorten required workflow path ([7512274](https://github.com/brandonocasey/rom-weaver/commit/7512274f7805089d23610b960a3b12b608854854))
* **ci:** split macOS and webapp jobs off the critical path ([#62](https://github.com/brandonocasey/rom-weaver/issues/62)) ([ff4fa53](https://github.com/brandonocasey/rom-weaver/commit/ff4fa5338922a4924156623dacb920fd65d13a31))
* **core:** cache shared file blocks ([734df40](https://github.com/brandonocasey/rom-weaver/commit/734df40a1406f942aece88f006e56151b59e3054))
* **docker:** shrink the published images, with HTTPS self-hosting ([#84](https://github.com/brandonocasey/rom-weaver/issues/84)) ([cc65345](https://github.com/brandonocasey/rom-weaver/commit/cc6534544535d07a6c6edc96dbe260c3a924a781))
* **react:** defer mobile runner eviction until work drains ([d60f4ac](https://github.com/brandonocasey/rom-weaver/commit/d60f4ac2b2b05afc8bffce9686e8e05996e125c0))
* **react:** release idle warmup runner ([d143018](https://github.com/brandonocasey/rom-weaver/commit/d1430186d070fd25ab2e91bb12c6b0b4a5a169b5))
* **react:** reuse warm wasm runner for light ops on apple mobile ([98f6dc8](https://github.com/brandonocasey/rom-weaver/commit/98f6dc8b0b0bb1314693499bf31007731ea154a2))
* **react:** skip deep validation for disabled patches ([48f8607](https://github.com/brandonocasey/rom-weaver/commit/48f86070c59b7219f2e4a5c1d1e14a8e8ad6db1a))
* **release:** reuse native build artifacts ([c5e5836](https://github.com/brandonocasey/rom-weaver/commit/c5e58367dcb0c0f6865f00d1a8d0958dd24c6d40))
* **release:** reuse tested wasm artifact ([524ec78](https://github.com/brandonocasey/rom-weaver/commit/524ec78209425711a821674e56af32f2c259882a))
* **webapp:** re-stage only the swapped patch on replace ([1b8f550](https://github.com/brandonocasey/rom-weaver/commit/1b8f5502151315c1aa5599d6de4e215c5cab5641))
* **webapp:** reduce first-drop latency ([a36b5b3](https://github.com/brandonocasey/rom-weaver/commit/a36b5b383512622efd5e15c769834053aa4264a1))


### Reverts

* **ci:** drop the Windows Rust toolchain cache ([#56](https://github.com/brandonocasey/rom-weaver/issues/56)) ([#58](https://github.com/brandonocasey/rom-weaver/issues/58)) ([9cc557a](https://github.com/brandonocasey/rom-weaver/commit/9cc557a49036cd3c72d5f475ed788e880012be94))
* **nod:** remove split codec gates ([2490c37](https://github.com/brandonocasey/rom-weaver/commit/2490c3721b781bf1c9ebfc38d47a7863ee14b388))
* **react:** drop pinned mobile output step ([ffa5371](https://github.com/brandonocasey/rom-weaver/commit/ffa53717eeaa4e3092c0c14fa54763ee21267a5d))


### Documentation

* **readme:** mark 0.6.3 first public release ([58a3351](https://github.com/brandonocasey/rom-weaver/commit/58a3351d4824ef3b81afddc45a9c2e7f192158e3))
* **readme:** mark 0.6.4 first public release ([09c29a5](https://github.com/brandonocasey/rom-weaver/commit/09c29a5ddabb13ff590edfd6ad379b8588d9fa55))
* **readme:** mark 0.6.7 as first public release ([da0a664](https://github.com/brandonocasey/rom-weaver/commit/da0a6649869788a5bf0a512a9aa2032c9259ebb8))


### Code Refactoring

* **cli:** unify arg structs, filter enum, expect/assume tokens ([f2ccf9e](https://github.com/brandonocasey/rom-weaver/commit/f2ccf9e55472715f593f1fe6e6b66b1c588dedbc))
* **webapp:** rename workerThreads to threads ([443604f](https://github.com/brandonocasey/rom-weaver/commit/443604fe8f1cb98a3ac68c154955464e089c42e4))


### Continuous Integration

* **release:** build releases as drafts so immutability works ([#44](https://github.com/brandonocasey/rom-weaver/issues/44)) ([30478f6](https://github.com/brandonocasey/rom-weaver/commit/30478f60e397c703f560514f4f4e0a70f04a3f76))

## [0.7.0](https://github.com/brandonocasey/rom-weaver/compare/v0.6.7...v0.7.0) (2026-07-22)


### Features

* **cli:** add inspect command alias ([#89](https://github.com/brandonocasey/rom-weaver/issues/89)) ([8294a34](https://github.com/brandonocasey/rom-weaver/commit/8294a34f083ef6c6c53061b933b9c9e3ffc4df4e))
* **install:** more install methods, and fix the broken npm one ([#83](https://github.com/brandonocasey/rom-weaver/issues/83)) ([0ddd8dd](https://github.com/brandonocasey/rom-weaver/commit/0ddd8ddf42de8f283ebff16d0335869a5a9dee19))


### Bug Fixes

* **release:** keep release PRs current ([#92](https://github.com/brandonocasey/rom-weaver/issues/92)) ([9d6bcbc](https://github.com/brandonocasey/rom-weaver/commit/9d6bcbc70ef623ed462a6234fe58a7098c8cebea))
* **tests:** replace the corrupt raw32.chd fixture ([#86](https://github.com/brandonocasey/rom-weaver/issues/86)) ([87b4ad4](https://github.com/brandonocasey/rom-weaver/commit/87b4ad418d224e69b02e6fea569fe538b31f01ec))
* **webapp:** default an unset build channel to prod ([#88](https://github.com/brandonocasey/rom-weaver/issues/88)) ([d7bc700](https://github.com/brandonocasey/rom-weaver/commit/d7bc70037ac184b8e8de282ffd4f7195cda64d0a))


### Performance Improvements

* **docker:** shrink the published images, with HTTPS self-hosting ([#84](https://github.com/brandonocasey/rom-weaver/issues/84)) ([cc65345](https://github.com/brandonocasey/rom-weaver/commit/cc6534544535d07a6c6edc96dbe260c3a924a781))

## [0.6.7](https://github.com/brandonocasey/rom-weaver/compare/v0.6.6...v0.6.7) (2026-07-22)


### ⚠ BREAKING CHANGES

* **bundle:** reset bundle format to v1
* **cli:** unify arg structs, filter enum, expect/assume tokens
* **webapp:** the React form components' workerThreads prop is now threads.
* rename manifests to bundles

### Features

* **app:** basis-aware chain verification at apply time ([c50fc06](https://github.com/brandonocasey/rom-weaver/commit/c50fc06de47821cee388080a522b3de9c972c1fb))
* **app:** detect bundles by content not filename ([fda5e2f](https://github.com/brandonocasey/rom-weaver/commit/fda5e2f4f728ceea4df1db1098f0490cc4194e35))
* **app:** per-patch basis field in the bundle schema (v2) ([18ac390](https://github.com/brandonocasey/rom-weaver/commit/18ac390b444d91242808af44c2473d41160c7a68))
* **app:** verification planner + patch-validate --plan ([c53d073](https://github.com/brandonocasey/rom-weaver/commit/c53d073ca02f8111d5d925ddbe32df4b4abae8f0))
* **bundle:** preserve metadata on replacement ([a69cf5e](https://github.com/brandonocasey/rom-weaver/commit/a69cf5e97676568e859a862b82c24fafb2ca072f))
* **bundle:** reset bundle format to v1 ([91abe6f](https://github.com/brandonocasey/rom-weaver/commit/91abe6fcca8e424dbc833abcabece54bae19c6f9))
* **cargo:** publish workspace crates ([92135f9](https://github.com/brandonocasey/rom-weaver/commit/92135f9a9da456038eb026e591fe3b042b8a1018))
* **ci:** add pull request preview deployments ([5386f6f](https://github.com/brandonocasey/rom-weaver/commit/5386f6fdf16163de06e48542b051a7e675bcf63f))
* **ci:** cascade webapp deploys down the channel ladder ([521e696](https://github.com/brandonocasey/rom-weaver/commit/521e6960d272efb89bc8d4dbc967885af115e67b))
* **cli:** accept '-' stdin input for checksum and probe ([aedb4cc](https://github.com/brandonocasey/rom-weaver/commit/aedb4ccd78ebafb6053651b085e314d62e44a013))
* **cli:** add --color/--no-color, completions, unify entry ([b88bfba](https://github.com/brandonocasey/rom-weaver/commit/b88bfba5298f3e53e352887b516b3bf3c3f5f583))
* **cli:** add configurable log levels ([13a7775](https://github.com/brandonocasey/rom-weaver/commit/13a77754bfb02fbb621752bfaa1aac2ae3e06950))
* **cli:** add dependency trace flag ([a98891f](https://github.com/brandonocasey/rom-weaver/commit/a98891ffa5f0d32943267c8cb42bc5a94fdc8d50))
* **cli:** add prebuilt install methods ([23a2197](https://github.com/brandonocasey/rom-weaver/commit/23a2197ed6b848d85e1bfec3cf3cda96fcf62c17))
* **cli:** add weave alias for patch apply ([4653c0e](https://github.com/brandonocasey/rom-weaver/commit/4653c0e02102b94830bade3ec515b1529d12d9d4))
* **cli:** preflight input and output access ([f757fd9](https://github.com/brandonocasey/rom-weaver/commit/f757fd9bbd8780f1353af1b4232b4f35ecb3ea96))
* **cli:** publish native npm packages ([18544a2](https://github.com/brandonocasey/rom-weaver/commit/18544a27b36306b21a74711c4ab5f40c1d30e204))
* **cli:** unify bundle with apply + schema authoring ([6c088a0](https://github.com/brandonocasey/rom-weaver/commit/6c088a06e64c3a0f5aca53bc4e2dca91292c8339))
* **core:** granular patch check scopes ([636c796](https://github.com/brandonocasey/rom-weaver/commit/636c796e6f9828d2b68c1e92f58c1baa9aa9ba7a))
* **core:** name the path an i/o failure blames ([f442b29](https://github.com/brandonocasey/rom-weaver/commit/f442b29708d9271d4997bb29e7d2c49e4a875317))
* **docker:** publish major series tag from 1.0.0 on ([1bed0f0](https://github.com/brandonocasey/rom-weaver/commit/1bed0f02a7323f335ef9152338b4c5a499f4b309))
* **manifest:** reuse staged export sources ([4836b8d](https://github.com/brandonocasey/rom-weaver/commit/4836b8d08b8ab717c6c7a5c9ed35461d24c4bfa4))
* **patch:** add editable patch version/author metadata ([a3598e2](https://github.com/brandonocasey/rom-weaver/commit/a3598e23286d093801adb3b34bb47a6e67172c49))
* **patch:** add format-aware preflight ([57c56ba](https://github.com/brandonocasey/rom-weaver/commit/57c56ba5e31b8863e30f4369da4ecb19352d0322))
* **patches:** add typed Solid metadata ([a6bfa29](https://github.com/brandonocasey/rom-weaver/commit/a6bfa29b5c20d23a8acadf2ad33b1440c9e23d97))
* **patches:** auto-detect N64 byte order ([0dc3afd](https://github.com/brandonocasey/rom-weaver/commit/0dc3afdbf735a4926513c1e898d9de9084e78a37))
* **patches:** report normalized whole-file endpoint metadata ([ce4bf9f](https://github.com/brandonocasey/rom-weaver/commit/ce4bf9fc5a0f3a7a4306d758213e7a8e7e7ca4bc))
* **prototype:** add ROM edge cases ([f70e9dc](https://github.com/brandonocasey/rom-weaver/commit/f70e9dcb6fb9ed03d518e4a84fb1ad13d49a5896))
* **prototype:** explore patch layout ([f883ddf](https://github.com/brandonocasey/rom-weaver/commit/f883ddfef47838355a62d242e847afa649e34bfe))
* **react:** add host OPFS ingest ([1576031](https://github.com/brandonocasey/rom-weaver/commit/1576031c42fba1ef0747f87b09f9349657fc9281))
* **react:** add license attribution to settings dialog ([c028a0b](https://github.com/brandonocasey/rom-weaver/commit/c028a0b6454b213bc4ee59cfba0f651a4c6efccf))
* **react:** add mobile-forward webapp ([f75cbc6](https://github.com/brandonocasey/rom-weaver/commit/f75cbc6b3ca3d649dc91428a51a6d3baa864b6e0))
* **react:** animate input identification ([b52a3b4](https://github.com/brandonocasey/rom-weaver/commit/b52a3b499f76ef7fdea181f84bab055268bb99de))
* **react:** author basis select + basis frozen into bundle exports ([d910b63](https://github.com/brandonocasey/rom-weaver/commit/d910b63195deb48833d8cb955cd5eb65c3240a62))
* **react:** bundle-edit mode gates authoring behind an explicit editor ([78dbf07](https://github.com/brandonocasey/rom-weaver/commit/78dbf07c3c0751c0ef879bbb5f3105c05b7b3b47))
* **react:** bytes field in patch verification and slotted expected-rom look ([c13a95c](https://github.com/brandonocasey/rom-weaver/commit/c13a95c9241b872349dae7765acefe8ffc80c8db))
* **react:** chain verdict chips + one-click order fix ([eb5e0e0](https://github.com/brandonocasey/rom-weaver/commit/eb5e0e08d7f3c7413037221d6c82428985aaeb85))
* **react:** content-probe non-canonical bundle json on drop ([19c3b79](https://github.com/brandonocasey/rom-weaver/commit/19c3b7913580881d8af1389137c7e5845e2d8849))
* **react:** edit patch name and description inline on the card in bundle-edit mode ([e3983e8](https://github.com/brandonocasey/rom-weaver/commit/e3983e8325f4c09463efff0d1907342130e58b73))
* **react:** empty-state landing hero ([e78d66a](https://github.com/brandonocasey/rom-weaver/commit/e78d66a80de792c3e0e38c7cbcd435de51b5dbff))
* **react:** fell-line drop-zone hero ([0099b8b](https://github.com/brandonocasey/rom-weaver/commit/0099b8bf3bc87613e84362b34f4b5170dc5149cd))
* **react:** fluid rhythm tokens across viewports ([8292eba](https://github.com/brandonocasey/rom-weaver/commit/8292eba841251a9cc7010191018172d9f8a6b8b5))
* **react:** format-aware bundle export action label ([a8ec95a](https://github.com/brandonocasey/rom-weaver/commit/a8ec95a6ae9fc588d5ee6727bac59d41a6202432))
* **react:** improve patch reorder controls ([017affa](https://github.com/brandonocasey/rom-weaver/commit/017affa71006314052a5e566ebba6af8410a8cd4))
* **react:** localize chain verification chrome + disc-track actuals fix ([3a92e34](https://github.com/brandonocasey/rom-weaver/commit/3a92e3461e1a62f10d7bda5c28b17e824ec99256))
* **react:** log startup config ([aca0ac5](https://github.com/brandonocasey/rom-weaver/commit/aca0ac55aa4d3a94909f47be81333094ec118392))
* **react:** make manifest export opt-in ([9b3fa3a](https://github.com/brandonocasey/rom-weaver/commit/9b3fa3a4b5dd5e98d84981ea77a13237758ff435))
* **react:** make manifest exports re-downloadable ([0ca013f](https://github.com/brandonocasey/rom-weaver/commit/0ca013fd6525a8769b2a475a89119a509f495799))
* **react:** mark rom rows from the chain-input patch's own checks ([a440db1](https://github.com/brandonocasey/rom-weaver/commit/a440db1914d2bb73b2d211af3461a5aca69b8346))
* **react:** masthead tool labels on wide screens ([637048d](https://github.com/brandonocasey/rom-weaver/commit/637048d32fb523f5e47b9a88b6a4af45f02a8cb3))
* **react:** morph hero into add-row on bench fill ([dfbcf33](https://github.com/brandonocasey/rom-weaver/commit/dfbcf3314272e614f9aefc2e5de11f759ebcc713))
* **react:** move patch card actions into a three-dot menu ([241b069](https://github.com/brandonocasey/rom-weaver/commit/241b06929127a7855819d770eabda69415fd1daf))
* **react:** pin output step and slim dock on mobile ([143ac41](https://github.com/brandonocasey/rom-weaver/commit/143ac412b9ce205a56dd17db87aa28541f0ef11d))
* **react:** plan-driven output verification line ([33fc898](https://github.com/brandonocasey/rom-weaver/commit/33fc89824091ed6764830be1b5937de03fffa979))
* **react:** plan-fed ROM Expected group + base-conflict notice ([e03b363](https://github.com/brandonocasey/rom-weaver/commit/e03b363771a3c8decc568e38d1142ac01b8273f7))
* **react:** plan-mode chain validation ([0ec8365](https://github.com/brandonocasey/rom-weaver/commit/0ec8365b27ea237e8d0ab00607353195ff94bca0))
* **react:** refine responsive apply workflow ([92fd5b3](https://github.com/brandonocasey/rom-weaver/commit/92fd5b3b8840870a3d6be9ff86fef6c136e08e45))
* **react:** remove report-issue button from log dialog ([2a6630d](https://github.com/brandonocasey/rom-weaver/commit/2a6630d1f49819fdd07ce311a53193aaf343b36e))
* **react:** rename apply workflow to weave ([bd22716](https://github.com/brandonocasey/rom-weaver/commit/bd22716bfa6c9a5cb486cd633d72c83c2a39d8af))
* **react:** rename the apply tab to weave with bundle-forward hero copy ([24aa367](https://github.com/brandonocasey/rom-weaver/commit/24aa36780dea3f2f204661410f869b4fc7f06d30))
* **react:** show bundle package as apply options readout ([e24b0a3](https://github.com/brandonocasey/rom-weaver/commit/e24b0a3094ad1cc7d4400313ffbf5b1ebf95b810))
* **react:** show bundle package dropdown in output options synced to settings ([0a5a25b](https://github.com/brandonocasey/rom-weaver/commit/0a5a25b5672cc97a8df60cf4c95badf242880351))
* **react:** show card-like ghost steps on desktop ([0f3aef9](https://github.com/brandonocasey/rom-weaver/commit/0f3aef9a748e9920c404b8f6b8b3f1726cff3ea7))
* **react:** structured fault well for failed patch validation ([b91e3ce](https://github.com/brandonocasey/rom-weaver/commit/b91e3ce8f9286e5b43c3cc89662364e8febcc780))
* **react:** two-column wide-bench layout ([c3db8cb](https://github.com/brandonocasey/rom-weaver/commit/c3db8cb89c1e140512fc1a1ea7c8be71a67fa5f7))
* **react:** unify header chrome and drop footer ([108abbb](https://github.com/brandonocasey/rom-weaver/commit/108abbb1c8545bd729143e68c000a0ecdcfd19ee))
* **react:** unify patch checks into one editable drawer, drop bundle-author mode ([00fa1fa](https://github.com/brandonocasey/rom-weaver/commit/00fa1fa4b28dd688556c1a5913ccc9b3643b1bc9))
* **react:** unify patch meta control slot ([05dd16b](https://github.com/brandonocasey/rom-weaver/commit/05dd16bdc012af797d8a455989e679f603f4db50))
* **react:** verify entered patch checks against the ROM ([53699a8](https://github.com/brandonocasey/rom-weaver/commit/53699a8150bd50b00142cc51c9ff5479e3af1eab))
* rename manifests to bundles ([d77b897](https://github.com/brandonocasey/rom-weaver/commit/d77b8971097f3fe74c76689283db206157e5887e))
* **wasm:** forward configurable log levels ([8dc45c2](https://github.com/brandonocasey/rom-weaver/commit/8dc45c223b8718b6c73e4a58cf6238ff4a8c1c10))
* **wasm:** raise linear memory ceiling to 4gib ([2ada45c](https://github.com/brandonocasey/rom-weaver/commit/2ada45c51a9111275dcbbc6327dfe7ec71c51c5c))
* **webapp:** add create sample assets ([#63](https://github.com/brandonocasey/rom-weaver/issues/63)) ([5843528](https://github.com/brandonocasey/rom-weaver/commit/5843528b840ae0eeb136c45dd3a2213ab1726608))
* **webapp:** add first weave demo ([fdf0b2e](https://github.com/brandonocasey/rom-weaver/commit/fdf0b2e3aa72c461d72a11eba25c6df5cbc16ee5))
* **webapp:** adopt renamed CLI arg wire fields ([3a350b7](https://github.com/brandonocasey/rom-weaver/commit/3a350b77b4e18464d6c13f0d6dedd85df425c59e))
* **webapp:** channel identity + selectable accent themes ([b0b510e](https://github.com/brandonocasey/rom-weaver/commit/b0b510ef486aca5746959e6c9baaefb260509263))
* **webapp:** clarify patch preflight ([10f84eb](https://github.com/brandonocasey/rom-weaver/commit/10f84eb6fbcfacaace9671678e9fd1ffe16f5a2a))
* **webapp:** improve patch selection dialog ([394b180](https://github.com/brandonocasey/rom-weaver/commit/394b180887a0ce48144fac8b43db067e9cb09e5a))
* **webapp:** re-dye the logo per accent and per-channel app icons ([e704e68](https://github.com/brandonocasey/rom-weaver/commit/e704e681fa988ad88fea0856385b7ddc371b8ef1))
* **webapp:** redirect www to the bare apex ([7175fe6](https://github.com/brandonocasey/rom-weaver/commit/7175fe6e0b6428d69c874919a9f1bc78195ad2f9))
* **webapp:** relabel donate link as tip ([c4aa94f](https://github.com/brandonocasey/rom-weaver/commit/c4aa94f836214b7919ec6894c3b322362c172e08))
* **webapp:** replace a patch from an archive ([a9e9049](https://github.com/brandonocasey/rom-weaver/commit/a9e9049cddffc13d3e1fecc638bd18cf503ba2e3))
* **webapp:** show accent colours as swatches, drop the channel URL override ([1aaf26b](https://github.com/brandonocasey/rom-weaver/commit/1aaf26b2d3f4bb19d5dbcbba8176f80cd3892a13))
* **webapp:** virtualize log dialog trace list ([4f34205](https://github.com/brandonocasey/rom-weaver/commit/4f3420583635310348982440bba78414c1c2aac9))
* **webapp:** warn on doubled output extension ([f1bea83](https://github.com/brandonocasey/rom-weaver/commit/f1bea83f8bd210593cac833eb8ad2c810eb394eb))


### Bug Fixes

* **app:** gate bundle entry outputChecks to chain-prefix selections ([567ed81](https://github.com/brandonocasey/rom-weaver/commit/567ed810f4548d3eb21bc5589c362350196b9702))
* **app:** verify no-evidence patches against base ([dd5668a](https://github.com/brandonocasey/rom-weaver/commit/dd5668a0aee7e7a15f819d77a03b33b62b99be2e))
* **browser:** stabilize workflow staging ([eba0510](https://github.com/brandonocasey/rom-weaver/commit/eba0510cb2874f10ddac67079a34f8d2ef8370ed))
* **bundle:** host schema $id on github pages ([e5be829](https://github.com/brandonocasey/rom-weaver/commit/e5be829b90a3ae91f97674f57825eb373ee892a6))
* **bundle:** point schema $id at rom-weaver.com ([4ada54f](https://github.com/brandonocasey/rom-weaver/commit/4ada54f39b3b3a9dd0abaeefc24719d7cf02f3eb))
* **cargo:** make workspace crates publishable ([#24](https://github.com/brandonocasey/rom-weaver/issues/24)) ([1b87942](https://github.com/brandonocasey/rom-weaver/commit/1b87942e00734c0caba0f5b6da79984f59682b27))
* **cargo:** restore xdvdfs dev-dependencies dropped by publish metadata ([8d75a39](https://github.com/brandonocasey/rom-weaver/commit/8d75a39892d2e392576a84d14e3a9338daae10a5))
* **chd:** bound split checksum workers ([2e95883](https://github.com/brandonocasey/rom-weaver/commit/2e9588368f8985bf5909c89b1b85454c88703711))
* **checksum:** corroborate snes copier header detection ([5a12cbe](https://github.com/brandonocasey/rom-weaver/commit/5a12cbe7daa76bb1ea2a4a4b5b495bc15c8a4bee))
* **ci:** drop --offline from third-party license metadata ([535299b](https://github.com/brandonocasey/rom-weaver/commit/535299bd0bff24197574506a729c300f6e7212c0))
* **ci:** let the Rust gate cancel with the run instead of failing ([#60](https://github.com/brandonocasey/rom-weaver/issues/60)) ([437353b](https://github.com/brandonocasey/rom-weaver/commit/437353b61dbe9dd3fa1e9f5feff46a4bc14e62f4))
* **ci:** match cloudflare already-exists error code 8000002 ([a990607](https://github.com/brandonocasey/rom-weaver/commit/a990607822db4ac395773590a6f18d63158b5e3a))
* **ci:** repair the pipeline from toolchain provisioning through e2e ([#13](https://github.com/brandonocasey/rom-weaver/issues/13)) ([670adab](https://github.com/brandonocasey/rom-weaver/commit/670adabbe297fe97050d8b1282df12b4f7dfcf26))
* **ci:** resolve Windows CLI binaries ([354adc7](https://github.com/brandonocasey/rom-weaver/commit/354adc776be41c57883edba2fe5ef10002a0b29d))
* **ci:** unbreak npm ci and the release workflow's pre-checkout gh calls ([#31](https://github.com/brandonocasey/rom-weaver/issues/31)) ([e945c2a](https://github.com/brandonocasey/rom-weaver/commit/e945c2abcb5822f4149720cf617b5e53560d4beb))
* **ci:** use cross-spawn for npm publishing ([cfc1e9b](https://github.com/brandonocasey/rom-weaver/commit/cfc1e9b3d6a0773ff62a6551ddf0236b022ed87d))
* **ci:** use npm.cmd on Windows ([0edab6a](https://github.com/brandonocasey/rom-weaver/commit/0edab6ab1fce39f2c3c59ffbba1906386e078c03))
* **cli:** align smoke and man packaging ([4a1ab01](https://github.com/brandonocasey/rom-weaver/commit/4a1ab0169dca3aea826063e9ada45cbdfebe5726))
* **cli:** migrate remaining wasm payloads, scripts, and expect/assume edges ([4ad7de3](https://github.com/brandonocasey/rom-weaver/commit/4ad7de386a480fc7a50493d83d08a85bf1e5ba19))
* **cli:** reject patch output aliases ([d4cf798](https://github.com/brandonocasey/rom-weaver/commit/d4cf798b6e1d71dc2750cd675af180b7b5e8357d))
* **cli:** silence bundle context warning ([7b53012](https://github.com/brandonocasey/rom-weaver/commit/7b53012a95ffdda842668f0077ad35a34aaf8cc5))
* **cli:** update user-facing strings that named removed flags ([5a9e7e2](https://github.com/brandonocasey/rom-weaver/commit/5a9e7e2bf165fac677934c5dd277093b82111375))
* **config:** exclude vendored rust from fmt gate ([9f38de5](https://github.com/brandonocasey/rom-weaver/commit/9f38de516089297565e78a52af0f02845240fec8))
* **containers:** make extraction transactional ([abf0c6e](https://github.com/brandonocasey/rom-weaver/commit/abf0c6e10c6bd0542935337f512031d654c88ef8))
* **core:** report compression worker panics ([ba2d92d](https://github.com/brandonocasey/rom-weaver/commit/ba2d92d2aab783b2a432735467f19b8daf125238))
* **deps:** restore vendor submodule gitlinks ([6c737be](https://github.com/brandonocasey/rom-weaver/commit/6c737be0f3efe28be79086b9c3f62e8d9d3364f4))
* **docker:** let the CLI image run as any --user ([7d01bec](https://github.com/brandonocasey/rom-weaver/commit/7d01beccef74ae0cf6ca790755fe4b0a9340d4a2))
* **docker:** make the build caches actually cache ([#46](https://github.com/brandonocasey/rom-weaver/issues/46)) ([c0f913b](https://github.com/brandonocasey/rom-weaver/commit/c0f913b129bed0c3be8140d4c3e5b6c69c893795))
* **docker:** set pipefail for piped builder RUNs ([e42bc80](https://github.com/brandonocasey/rom-weaver/commit/e42bc80b1d8e17b51093720956eb7aa051bbef6a))
* **docs:** stop doctoc rewriting non-markdown files ([e3f09b2](https://github.com/brandonocasey/rom-weaver/commit/e3f09b2cf2d12f40c2b337ba923a87280d4ab0be))
* **e2e:** pass inputs with explicit flags ([5c58a6c](https://github.com/brandonocasey/rom-weaver/commit/5c58a6cf1ccee2f8ecb492520f2392a549ff6f4c))
* **gdrom:** harden ISO writer layout ([e4b34cd](https://github.com/brandonocasey/rom-weaver/commit/e4b34cd5843b434fc9efd5c4c38c5ec4211a7572))
* **libarchive:** relay 7z LZMA2 MT progress while a drain waits on a worker ([#61](https://github.com/brandonocasey/rom-weaver/issues/61)) ([2dd0011](https://github.com/brandonocasey/rom-weaver/commit/2dd0011c6f157fb4805f1b85e036dd85e801e8a0))
* **metadata:** normalize author name ([2464b90](https://github.com/brandonocasey/rom-weaver/commit/2464b905a72a68c4a3ff556da1e670c54e54cc8f))
* **nod:** resync vendored fork with upstream, dropping read-on-main ([3b982cf](https://github.com/brandonocasey/rom-weaver/commit/3b982cfbcc0af1148a2b6ef054307a84af9465d4))
* **prototype:** refine narrow layout ([73e3605](https://github.com/brandonocasey/rom-weaver/commit/73e360536cd4955de3fa4f0f3e86688dc25ef9de))
* **pwa:** serialize COEP mode hydration ([2d25aeb](https://github.com/brandonocasey/rom-weaver/commit/2d25aebd81ea60d469977a6bb6b5a7c7a864e238))
* **react:** anchor update banner to measured dock height ([440839a](https://github.com/brandonocasey/rom-weaver/commit/440839a2ee26f58fc458546b73082a26188dbe79))
* **react:** avoid dead iOS save fallback ([aac1aea](https://github.com/brandonocasey/rom-weaver/commit/aac1aea1984dab3fad75db3b1cb944b05283c774))
* **react:** clarify empty workflow motion ([53ba085](https://github.com/brandonocasey/rom-weaver/commit/53ba08501d21535b68de97217510d4a2051039f4))
* **react:** clarify output header mode ([c52cb5d](https://github.com/brandonocasey/rom-weaver/commit/c52cb5d7de3da274117c4903f0a6a541e86c0509))
* **react:** cluster mobile masthead tools, 44px touch targets ([a814786](https://github.com/brandonocasey/rom-weaver/commit/a81478602ae3b1d29f4e95ee1ae163fc6c3de4a0))
* **react:** commit pointer reorders reliably ([c711442](https://github.com/brandonocasey/rom-weaver/commit/c7114429786fe3c1f00584bae55b0e75d020de83))
* **react:** drop empty patch options drawers outside bundle-edit mode ([cebc6a4](https://github.com/brandonocasey/rom-weaver/commit/cebc6a43b0324f394f5dcd56a8f5e00b98d4077e))
* **react:** fall back to a generic drop-input label ([fac1399](https://github.com/brandonocasey/rom-weaver/commit/fac13992d0022102b0a54e2dbbe80cec063027d1))
* **react:** fit label and hash on one line at 300px ([bca426c](https://github.com/brandonocasey/rom-weaver/commit/bca426cb3b07e9b4160ed7f9e9b9efd3211cd6fd))
* **react:** flatten hero drop-zone crossfade on tab switch ([b2f4785](https://github.com/brandonocasey/rom-weaver/commit/b2f4785b68aa0e77826caeca5b1346a65b56ed82))
* **react:** gate nested chd split ([67db530](https://github.com/brandonocasey/rom-weaver/commit/67db530ba006c8d931658da41c91ef5dad34f1c5))
* **react:** harden runner lifecycle ([e66bddc](https://github.com/brandonocasey/rom-weaver/commit/e66bddc78c03fd8a9a5a6792fa1ad6fdaf21539f))
* **react:** header pin on the meta line, themed check add/remove, edits re-verify ([4dd65fc](https://github.com/brandonocasey/rom-weaver/commit/4dd65fcab94cf0645118f2f01fd9a674f05e0c91))
* **react:** hide internal operations scratch dir from surfaced paths ([b6621b8](https://github.com/brandonocasey/rom-weaver/commit/b6621b8a579727aba89497757c360f29020ac2f1))
* **react:** hold long hashes to one line ([c0578f8](https://github.com/brandonocasey/rom-weaver/commit/c0578f8ea5fc7d14a230257aa908ff9cbca8ef52))
* **react:** inset checks chip and hint from frame ([163d786](https://github.com/brandonocasey/rom-weaver/commit/163d786eb936626dd8c504f10685221303ce2f02))
* **react:** isolate ios wasm workers ([46538f4](https://github.com/brandonocasey/rom-weaver/commit/46538f41eb4da37e22ed84e031e3491f414daf32))
* **react:** isolate runtime output lifetimes ([3b8faae](https://github.com/brandonocasey/rom-weaver/commit/3b8faaed3556aeaf98bf4cb1f98fd38c94b413b0))
* **react:** keep mobile update toast in flow ([652ed93](https://github.com/brandonocasey/rom-weaver/commit/652ed93d4eee72fabb732dcb2e37b0f605232fc5))
* **react:** keep staged patch names visible ([4edde8f](https://github.com/brandonocasey/rom-weaver/commit/4edde8fd7dda169b2340fb7288f5bd5b8ac53858))
* **react:** label bundle action format ([961c9db](https://github.com/brandonocasey/rom-weaver/commit/961c9db1a81256ef5bf6ecfefbcb90835cf48a88))
* **react:** ladder down configured shared-memory max ([78477c1](https://github.com/brandonocasey/rom-weaver/commit/78477c18c3c36fd6f6f88a3cf7e28707858db0b7))
* **react:** limit quota error context ([25acbc0](https://github.com/brandonocasey/rom-weaver/commit/25acbc032af3d979a32956b3caf90bb73050ee4a))
* **react:** match paired BYTES check seam to row edges ([6dd6904](https://github.com/brandonocasey/rom-weaver/commit/6dd690436e028f601fd675998b66bfe2e7c2e995))
* **react:** meet WCAG 2.2 target-size + contrast in patch UI ([366ced3](https://github.com/brandonocasey/rom-weaver/commit/366ced3b8a8e1e8167504bd5d6ac16c89eb0fb89))
* **react:** move mobile nav to masthead ([cf21be1](https://github.com/brandonocasey/rom-weaver/commit/cf21be1b6979e6267786b6998505b9d4d07b7f7e))
* **react:** move Select all toolbar to bottom of patch-select modal ([07c52f3](https://github.com/brandonocasey/rom-weaver/commit/07c52f3f9055c27f72319ac7f1d140892448f367))
* **react:** own OPFS-backed source lifetimes ([51ad4f5](https://github.com/brandonocasey/rom-weaver/commit/51ad4f55a76851f8884e262833cc54d164ed2959))
* **react:** pair short expected-rom check rows like the resolved card ([bfa7f40](https://github.com/brandonocasey/rom-weaver/commit/bfa7f4099520add533c51f348a2096274de2f6a2))
* **react:** polish pinned output step and output-name alignment ([a7d3267](https://github.com/brandonocasey/rom-weaver/commit/a7d326752b9201ec1d469a021432a27ddca98535))
* **react:** preserve staged source identity ([7861299](https://github.com/brandonocasey/rom-weaver/commit/7861299a2a4b3e6029fabdc55d3f33a95cc8737a))
* **react:** reconcile strict lint rebase ([367ae8b](https://github.com/brandonocasey/rom-weaver/commit/367ae8ba6de1ce99708862fc1550f06d4bb2c2d2))
* **react:** rename output for enabled patches ([467f96e](https://github.com/brandonocasey/rom-weaver/commit/467f96e9a39c6a6adb06a6683d75f34f4063e2ec))
* **react:** report active extraction time ([99d5400](https://github.com/brandonocasey/rom-weaver/commit/99d5400ef31fe18e96f7aa7106803082983e7c76))
* **react:** satisfy biome defaults ([73c916b](https://github.com/brandonocasey/rom-weaver/commit/73c916b7f6eea0575012193441cbec912ad0e2c9))
* **react:** satisfy strict lint checks ([b0fb057](https://github.com/brandonocasey/rom-weaver/commit/b0fb05736c8f3dd54d76653013796207b6aa6fcc))
* **react:** serialize apply drop routing ([1f4f008](https://github.com/brandonocasey/rom-weaver/commit/1f4f008970ea9e3959e2e8d13fe9bdce2711bf73))
* **react:** share the url hash between the tab router and bundle-edit mode ([881462e](https://github.com/brandonocasey/rom-weaver/commit/881462e9b52e1b34c5f00c80020b012311926d71))
* **react:** sharpen weave hero copy to decompressed-rom + download framing ([0c5df9e](https://github.com/brandonocasey/rom-weaver/commit/0c5df9e547a553f78fa2fca52866e1622b302b17))
* **react:** shorten build version display ([baac954](https://github.com/brandonocasey/rom-weaver/commit/baac954c707ccaba15858e290128fbd1813d0b85))
* **react:** show extract chain for bundle inputs ([29297e8](https://github.com/brandonocasey/rom-weaver/commit/29297e874c2872a090802fdbd3fbff9cb021af77))
* **react:** stabilize browser input staging ([089c81c](https://github.com/brandonocasey/rom-weaver/commit/089c81ce711bba20792769dacce05ae10af7992d))
* **react:** stop ios lag and view-transition flicker ([5b5b6fb](https://github.com/brandonocasey/rom-weaver/commit/5b5b6fbb2c2342b5c8899d6d69c042c03989293a))
* **react:** stop wiping shared OPFS storage ([2dcad83](https://github.com/brandonocasey/rom-weaver/commit/2dcad8380475765b34de6e4d2729595a6fb15bd5))
* **react:** strip operations scratch dir from patch selection breadcrumbs ([d0f024e](https://github.com/brandonocasey/rom-weaver/commit/d0f024e49bb903b3dd50da3c55ba073dc5713aab))
* **react:** unify check-value sizing, hold one line at 300px ([62afeff](https://github.com/brandonocasey/rom-weaver/commit/62afeff800e2ea7f9d6693e68709fd9cc990dbda))
* **react:** unify form control text size on ios ([a78e69e](https://github.com/brandonocasey/rom-weaver/commit/a78e69e72c86823ca4b3cc44cd2ed804140ce3db))
* **react:** update project links ([1b0c597](https://github.com/brandonocasey/rom-weaver/commit/1b0c5978876e3a25f4568d2a6f934efbb27abea2))
* **react:** use server.ws for vite hmr options ([3a4d11b](https://github.com/brandonocasey/rom-weaver/commit/3a4d11b6f99e294848a59169fe663b83c1f2f8a5))
* **react:** widen single patch card ([34233f0](https://github.com/brandonocasey/rom-weaver/commit/34233f03cbf396320232188b143ed358d2594dad))
* **release:** aggregate prerelease changelogs ([#22](https://github.com/brandonocasey/rom-weaver/issues/22)) ([421618f](https://github.com/brandonocasey/rom-weaver/commit/421618f8df984ce87baf8f3d46c47a0bf1947821))
* **release:** build Homebrew checksums from artifacts ([bfbe91f](https://github.com/brandonocasey/rom-weaver/commit/bfbe91fbc2a49f4e13dfc57f3d88957aa2b3476e))
* **release:** download draft checksums ([c8202a1](https://github.com/brandonocasey/rom-weaver/commit/c8202a1853b2ba5fc3f37f2164e0fac19897217e))
* **release:** keep prereleases off latest for npm and docker ([651c1ac](https://github.com/brandonocasey/rom-weaver/commit/651c1ac78c066a4f9607eef7891dcd6dc073a35d))
* **release:** keep webapp archives raw ([#73](https://github.com/brandonocasey/rom-weaver/issues/73)) ([c1f62b8](https://github.com/brandonocasey/rom-weaver/commit/c1f62b8064add58ce5af93c348836c47d3c65ead))
* **release:** name the prerelease channel beta everywhere ([401c105](https://github.com/brandonocasey/rom-weaver/commit/401c105312c80b75180cc7b3f51952cb5ac951e3))
* **release:** resolve draft release by tag ([959b044](https://github.com/brandonocasey/rom-weaver/commit/959b044685ad9d702ebc49673fd68b2da0b8490a))
* **release:** retry draft checksum discovery ([dd61c61](https://github.com/brandonocasey/rom-weaver/commit/dd61c61d851cd810723ff1cd68147065731d44aa))
* resolve open CodeQL security alerts ([#29](https://github.com/brandonocasey/rom-weaver/issues/29)) ([43f49fd](https://github.com/brandonocasey/rom-weaver/commit/43f49fde351149c8f201f426754717c2152dadbf))
* **rust:** remove lint suppression debt ([6064640](https://github.com/brandonocasey/rom-weaver/commit/6064640cc3e216bca51a28323b3c6de5ba62d733))
* **vendor:** repair vendored test targets exposed by workspace membership ([12c6b91](https://github.com/brandonocasey/rom-weaver/commit/12c6b91f1d06f4582b8cc22c5f5bba9d64046ec3))
* **wasm:** add multi-select host import ([c624824](https://github.com/brandonocasey/rom-weaver/commit/c6248245b4d3a065c5ec17f7215efdefaba7a1c9))
* **webapp:** align log header controls ([6e5ae23](https://github.com/brandonocasey/rom-weaver/commit/6e5ae2350be5e9d7f2bd17edc2d99647227d93ac))
* **webapp:** cancel pending-drop timers on unmount ([#49](https://github.com/brandonocasey/rom-weaver/issues/49)) ([aba587d](https://github.com/brandonocasey/rom-weaver/commit/aba587d0e1541d8da5722740ecfa4d37748a31fa))
* **webapp:** compress the generated service worker ([abfb014](https://github.com/brandonocasey/rom-weaver/commit/abfb0149084d68d565201509b8471e864236065d))
* **webapp:** derive nested thread worker URL from the worker's own script ([#30](https://github.com/brandonocasey/rom-weaver/issues/30)) ([e04e8fd](https://github.com/brandonocasey/rom-weaver/commit/e04e8fd2e6ebc1e2d9c1dea36b73c7a22bbe1d55))
* **webapp:** drop CNAME from the static asset copy list ([3e0ab2e](https://github.com/brandonocasey/rom-weaver/commit/3e0ab2e75bd92022998f8d42f542b949bccc0d60))
* **webapp:** emit gzip siblings alongside brotli ([5fd2e07](https://github.com/brandonocasey/rom-weaver/commit/5fd2e07db1e33800614429de6193c9e6e3e716b9))
* **webapp:** group discs during staging ([c583163](https://github.com/brandonocasey/rom-weaver/commit/c583163a89d7a051984e43052ecd0edc3289d6f5))
* **webapp:** keep chained patch verdicts through readiness ([0825c43](https://github.com/brandonocasey/rom-weaver/commit/0825c43e835bba48b272e2781238a19560be997f))
* **webapp:** keep log actions right aligned ([5b80433](https://github.com/brandonocasey/rom-weaver/commit/5b80433ea55d64316c4e038f5dad67628f30e552))
* **webapp:** keep progress cancel off the bar on phones ([334e703](https://github.com/brandonocasey/rom-weaver/commit/334e7033d532c8253b8fa9df16a66ca206f7c891))
* **webapp:** move disc checksum timing ([3a957ad](https://github.com/brandonocasey/rom-weaver/commit/3a957adf6fe5d19952513ba8ec2cff793b988da4))
* **webapp:** patch brace-expansion DoS advisories ([e7be870](https://github.com/brandonocasey/rom-weaver/commit/e7be87020f941bf6379502b0d2ddb2879517bf9d))
* **webapp:** preserve patchless output extension ([82ddaf9](https://github.com/brandonocasey/rom-weaver/commit/82ddaf92fbb769a8c506b7356257b8a792224e74))
* **webapp:** preserve staging fallbacks ([37c7847](https://github.com/brandonocasey/rom-weaver/commit/37c7847b7fd7abccfd1b114c0fd7afe8436dd3ae))
* **webapp:** prevent duplicate validation ([c2d4326](https://github.com/brandonocasey/rom-weaver/commit/c2d43264cf857a7508d90591fe96100546b8e875))
* **webapp:** regenerate first-weave sample at bundle v1 ([f7948b0](https://github.com/brandonocasey/rom-weaver/commit/f7948b009bacb08d71bac841db5138e6b82d5549))
* **webapp:** restore Create tab label ([1219dbe](https://github.com/brandonocasey/rom-weaver/commit/1219dbe39a73298e423cbc7b44c6817881824985))
* **webapp:** retire stale download when new files are dropped ([bc83d2f](https://github.com/brandonocasey/rom-weaver/commit/bc83d2fe63ce13051140398587793e4ea92e1eb7))
* **webapp:** retry OPFS removal while a handle is closing ([59644dc](https://github.com/brandonocasey/rom-weaver/commit/59644dc2d657fc6c290845866ebfb2cd453d9060))
* **webapp:** settle bundle verification ([fa57fa9](https://github.com/brandonocasey/rom-weaver/commit/fa57fa98cdda27c1bb8ac46be270039f78bb167c))
* **webapp:** show extracted files in drawer ([5b41a02](https://github.com/brandonocasey/rom-weaver/commit/5b41a0289724554903e22f31f16a115e8a3b551d))
* **webapp:** stack create sources and seat the swap hinge ([b5788ca](https://github.com/brandonocasey/rom-weaver/commit/b5788cad01d2d054873ee188afb08ee69a7049df))
* **webapp:** trace page-wide file drops ([8c68498](https://github.com/brandonocasey/rom-weaver/commit/8c68498a8450f393457121fa7a46e72b0ed15370))


### Performance Improvements

* **app:** batch independent patch validation into one wasm call ([c5a7063](https://github.com/brandonocasey/rom-weaver/commit/c5a7063a354a5876aa774cc34832ea1dd2ad46c1))
* **app:** skip container probe cascade for identified patch entries ([da5bd83](https://github.com/brandonocasey/rom-weaver/commit/da5bd8333f0fc65fa4c3f9cb280ee012de5a4c4c))
* **ci:** cache nightly wasm artifact ([3d8c290](https://github.com/brandonocasey/rom-weaver/commit/3d8c2900a632608bfb334fccddedaecacc682300))
* **ci:** shorten required workflow path ([7512274](https://github.com/brandonocasey/rom-weaver/commit/7512274f7805089d23610b960a3b12b608854854))
* **ci:** split macOS and webapp jobs off the critical path ([#62](https://github.com/brandonocasey/rom-weaver/issues/62)) ([ff4fa53](https://github.com/brandonocasey/rom-weaver/commit/ff4fa5338922a4924156623dacb920fd65d13a31))
* **core:** cache shared file blocks ([734df40](https://github.com/brandonocasey/rom-weaver/commit/734df40a1406f942aece88f006e56151b59e3054))
* **react:** defer mobile runner eviction until work drains ([d60f4ac](https://github.com/brandonocasey/rom-weaver/commit/d60f4ac2b2b05afc8bffce9686e8e05996e125c0))
* **react:** release idle warmup runner ([d143018](https://github.com/brandonocasey/rom-weaver/commit/d1430186d070fd25ab2e91bb12c6b0b4a5a169b5))
* **react:** reuse warm wasm runner for light ops on apple mobile ([98f6dc8](https://github.com/brandonocasey/rom-weaver/commit/98f6dc8b0b0bb1314693499bf31007731ea154a2))
* **react:** skip deep validation for disabled patches ([48f8607](https://github.com/brandonocasey/rom-weaver/commit/48f86070c59b7219f2e4a5c1d1e14a8e8ad6db1a))
* **release:** reuse native build artifacts ([c5e5836](https://github.com/brandonocasey/rom-weaver/commit/c5e58367dcb0c0f6865f00d1a8d0958dd24c6d40))
* **release:** reuse tested wasm artifact ([524ec78](https://github.com/brandonocasey/rom-weaver/commit/524ec78209425711a821674e56af32f2c259882a))
* **webapp:** re-stage only the swapped patch on replace ([1b8f550](https://github.com/brandonocasey/rom-weaver/commit/1b8f5502151315c1aa5599d6de4e215c5cab5641))
* **webapp:** reduce first-drop latency ([a36b5b3](https://github.com/brandonocasey/rom-weaver/commit/a36b5b383512622efd5e15c769834053aa4264a1))


### Reverts

* **ci:** drop the Windows Rust toolchain cache ([#56](https://github.com/brandonocasey/rom-weaver/issues/56)) ([#58](https://github.com/brandonocasey/rom-weaver/issues/58)) ([9cc557a](https://github.com/brandonocasey/rom-weaver/commit/9cc557a49036cd3c72d5f475ed788e880012be94))
* **nod:** remove split codec gates ([2490c37](https://github.com/brandonocasey/rom-weaver/commit/2490c3721b781bf1c9ebfc38d47a7863ee14b388))
* **react:** drop pinned mobile output step ([ffa5371](https://github.com/brandonocasey/rom-weaver/commit/ffa53717eeaa4e3092c0c14fa54763ee21267a5d))


### Documentation

* **readme:** mark 0.6.3 first public release ([58a3351](https://github.com/brandonocasey/rom-weaver/commit/58a3351d4824ef3b81afddc45a9c2e7f192158e3))
* **readme:** mark 0.6.4 first public release ([09c29a5](https://github.com/brandonocasey/rom-weaver/commit/09c29a5ddabb13ff590edfd6ad379b8588d9fa55))
* **readme:** mark 0.6.7 as first public release ([da0a664](https://github.com/brandonocasey/rom-weaver/commit/da0a6649869788a5bf0a512a9aa2032c9259ebb8))


### Code Refactoring

* **cli:** unify arg structs, filter enum, expect/assume tokens ([f2ccf9e](https://github.com/brandonocasey/rom-weaver/commit/f2ccf9e55472715f593f1fe6e6b66b1c588dedbc))
* **webapp:** rename workerThreads to threads ([443604f](https://github.com/brandonocasey/rom-weaver/commit/443604fe8f1cb98a3ac68c154955464e089c42e4))


### Continuous Integration

* **release:** build releases as drafts so immutability works ([#44](https://github.com/brandonocasey/rom-weaver/issues/44)) ([30478f6](https://github.com/brandonocasey/rom-weaver/commit/30478f60e397c703f560514f4f4e0a70f04a3f76))

## [0.6.6](https://github.com/brandonocasey/rom-weaver/compare/v0.6.5...v0.6.6) (2026-07-22)


### ⚠ BREAKING CHANGES

* **bundle:** reset bundle format to v1
* **cli:** unify arg structs, filter enum, expect/assume tokens
* **webapp:** the React form components' workerThreads prop is now threads.
* rename manifests to bundles

### Features

* **app:** basis-aware chain verification at apply time ([c50fc06](https://github.com/brandonocasey/rom-weaver/commit/c50fc06de47821cee388080a522b3de9c972c1fb))
* **app:** detect bundles by content not filename ([fda5e2f](https://github.com/brandonocasey/rom-weaver/commit/fda5e2f4f728ceea4df1db1098f0490cc4194e35))
* **app:** per-patch basis field in the bundle schema (v2) ([18ac390](https://github.com/brandonocasey/rom-weaver/commit/18ac390b444d91242808af44c2473d41160c7a68))
* **app:** verification planner + patch-validate --plan ([c53d073](https://github.com/brandonocasey/rom-weaver/commit/c53d073ca02f8111d5d925ddbe32df4b4abae8f0))
* **bundle:** preserve metadata on replacement ([a69cf5e](https://github.com/brandonocasey/rom-weaver/commit/a69cf5e97676568e859a862b82c24fafb2ca072f))
* **bundle:** reset bundle format to v1 ([91abe6f](https://github.com/brandonocasey/rom-weaver/commit/91abe6fcca8e424dbc833abcabece54bae19c6f9))
* **cargo:** publish workspace crates ([92135f9](https://github.com/brandonocasey/rom-weaver/commit/92135f9a9da456038eb026e591fe3b042b8a1018))
* **ci:** add pull request preview deployments ([5386f6f](https://github.com/brandonocasey/rom-weaver/commit/5386f6fdf16163de06e48542b051a7e675bcf63f))
* **ci:** cascade webapp deploys down the channel ladder ([521e696](https://github.com/brandonocasey/rom-weaver/commit/521e6960d272efb89bc8d4dbc967885af115e67b))
* **cli:** accept '-' stdin input for checksum and probe ([aedb4cc](https://github.com/brandonocasey/rom-weaver/commit/aedb4ccd78ebafb6053651b085e314d62e44a013))
* **cli:** add --color/--no-color, completions, unify entry ([b88bfba](https://github.com/brandonocasey/rom-weaver/commit/b88bfba5298f3e53e352887b516b3bf3c3f5f583))
* **cli:** add configurable log levels ([13a7775](https://github.com/brandonocasey/rom-weaver/commit/13a77754bfb02fbb621752bfaa1aac2ae3e06950))
* **cli:** add dependency trace flag ([a98891f](https://github.com/brandonocasey/rom-weaver/commit/a98891ffa5f0d32943267c8cb42bc5a94fdc8d50))
* **cli:** add prebuilt install methods ([23a2197](https://github.com/brandonocasey/rom-weaver/commit/23a2197ed6b848d85e1bfec3cf3cda96fcf62c17))
* **cli:** add weave alias for patch apply ([4653c0e](https://github.com/brandonocasey/rom-weaver/commit/4653c0e02102b94830bade3ec515b1529d12d9d4))
* **cli:** preflight input and output access ([f757fd9](https://github.com/brandonocasey/rom-weaver/commit/f757fd9bbd8780f1353af1b4232b4f35ecb3ea96))
* **cli:** publish native npm packages ([18544a2](https://github.com/brandonocasey/rom-weaver/commit/18544a27b36306b21a74711c4ab5f40c1d30e204))
* **cli:** unify bundle with apply + schema authoring ([6c088a0](https://github.com/brandonocasey/rom-weaver/commit/6c088a06e64c3a0f5aca53bc4e2dca91292c8339))
* **core:** granular patch check scopes ([636c796](https://github.com/brandonocasey/rom-weaver/commit/636c796e6f9828d2b68c1e92f58c1baa9aa9ba7a))
* **core:** name the path an i/o failure blames ([f442b29](https://github.com/brandonocasey/rom-weaver/commit/f442b29708d9271d4997bb29e7d2c49e4a875317))
* **docker:** publish major series tag from 1.0.0 on ([1bed0f0](https://github.com/brandonocasey/rom-weaver/commit/1bed0f02a7323f335ef9152338b4c5a499f4b309))
* **manifest:** reuse staged export sources ([4836b8d](https://github.com/brandonocasey/rom-weaver/commit/4836b8d08b8ab717c6c7a5c9ed35461d24c4bfa4))
* **patch:** add editable patch version/author metadata ([a3598e2](https://github.com/brandonocasey/rom-weaver/commit/a3598e23286d093801adb3b34bb47a6e67172c49))
* **patch:** add format-aware preflight ([57c56ba](https://github.com/brandonocasey/rom-weaver/commit/57c56ba5e31b8863e30f4369da4ecb19352d0322))
* **patches:** add typed Solid metadata ([a6bfa29](https://github.com/brandonocasey/rom-weaver/commit/a6bfa29b5c20d23a8acadf2ad33b1440c9e23d97))
* **patches:** auto-detect N64 byte order ([0dc3afd](https://github.com/brandonocasey/rom-weaver/commit/0dc3afdbf735a4926513c1e898d9de9084e78a37))
* **patches:** report normalized whole-file endpoint metadata ([ce4bf9f](https://github.com/brandonocasey/rom-weaver/commit/ce4bf9fc5a0f3a7a4306d758213e7a8e7e7ca4bc))
* **prototype:** add ROM edge cases ([f70e9dc](https://github.com/brandonocasey/rom-weaver/commit/f70e9dcb6fb9ed03d518e4a84fb1ad13d49a5896))
* **prototype:** explore patch layout ([f883ddf](https://github.com/brandonocasey/rom-weaver/commit/f883ddfef47838355a62d242e847afa649e34bfe))
* **react:** add host OPFS ingest ([1576031](https://github.com/brandonocasey/rom-weaver/commit/1576031c42fba1ef0747f87b09f9349657fc9281))
* **react:** add license attribution to settings dialog ([c028a0b](https://github.com/brandonocasey/rom-weaver/commit/c028a0b6454b213bc4ee59cfba0f651a4c6efccf))
* **react:** add mobile-forward webapp ([f75cbc6](https://github.com/brandonocasey/rom-weaver/commit/f75cbc6b3ca3d649dc91428a51a6d3baa864b6e0))
* **react:** animate input identification ([b52a3b4](https://github.com/brandonocasey/rom-weaver/commit/b52a3b499f76ef7fdea181f84bab055268bb99de))
* **react:** author basis select + basis frozen into bundle exports ([d910b63](https://github.com/brandonocasey/rom-weaver/commit/d910b63195deb48833d8cb955cd5eb65c3240a62))
* **react:** bundle-edit mode gates authoring behind an explicit editor ([78dbf07](https://github.com/brandonocasey/rom-weaver/commit/78dbf07c3c0751c0ef879bbb5f3105c05b7b3b47))
* **react:** bytes field in patch verification and slotted expected-rom look ([c13a95c](https://github.com/brandonocasey/rom-weaver/commit/c13a95c9241b872349dae7765acefe8ffc80c8db))
* **react:** chain verdict chips + one-click order fix ([eb5e0e0](https://github.com/brandonocasey/rom-weaver/commit/eb5e0e08d7f3c7413037221d6c82428985aaeb85))
* **react:** content-probe non-canonical bundle json on drop ([19c3b79](https://github.com/brandonocasey/rom-weaver/commit/19c3b7913580881d8af1389137c7e5845e2d8849))
* **react:** edit patch name and description inline on the card in bundle-edit mode ([e3983e8](https://github.com/brandonocasey/rom-weaver/commit/e3983e8325f4c09463efff0d1907342130e58b73))
* **react:** empty-state landing hero ([e78d66a](https://github.com/brandonocasey/rom-weaver/commit/e78d66a80de792c3e0e38c7cbcd435de51b5dbff))
* **react:** fell-line drop-zone hero ([0099b8b](https://github.com/brandonocasey/rom-weaver/commit/0099b8bf3bc87613e84362b34f4b5170dc5149cd))
* **react:** fluid rhythm tokens across viewports ([8292eba](https://github.com/brandonocasey/rom-weaver/commit/8292eba841251a9cc7010191018172d9f8a6b8b5))
* **react:** format-aware bundle export action label ([a8ec95a](https://github.com/brandonocasey/rom-weaver/commit/a8ec95a6ae9fc588d5ee6727bac59d41a6202432))
* **react:** improve patch reorder controls ([017affa](https://github.com/brandonocasey/rom-weaver/commit/017affa71006314052a5e566ebba6af8410a8cd4))
* **react:** label apply timing and manifest export progress ([bbe8adc](https://github.com/brandonocasey/rom-weaver/commit/bbe8adc684ecaf39f37fc3dc207709710fc02eff))
* **react:** localize chain verification chrome + disc-track actuals fix ([3a92e34](https://github.com/brandonocasey/rom-weaver/commit/3a92e3461e1a62f10d7bda5c28b17e824ec99256))
* **react:** log startup config ([aca0ac5](https://github.com/brandonocasey/rom-weaver/commit/aca0ac55aa4d3a94909f47be81333094ec118392))
* **react:** make manifest export opt-in ([9b3fa3a](https://github.com/brandonocasey/rom-weaver/commit/9b3fa3a4b5dd5e98d84981ea77a13237758ff435))
* **react:** make manifest exports re-downloadable ([0ca013f](https://github.com/brandonocasey/rom-weaver/commit/0ca013fd6525a8769b2a475a89119a509f495799))
* **react:** mark rom rows from the chain-input patch's own checks ([a440db1](https://github.com/brandonocasey/rom-weaver/commit/a440db1914d2bb73b2d211af3461a5aca69b8346))
* **react:** masthead tool labels on wide screens ([637048d](https://github.com/brandonocasey/rom-weaver/commit/637048d32fb523f5e47b9a88b6a4af45f02a8cb3))
* **react:** morph hero into add-row on bench fill ([dfbcf33](https://github.com/brandonocasey/rom-weaver/commit/dfbcf3314272e614f9aefc2e5de11f759ebcc713))
* **react:** move patch card actions into a three-dot menu ([241b069](https://github.com/brandonocasey/rom-weaver/commit/241b06929127a7855819d770eabda69415fd1daf))
* **react:** patch card name, description, and extract polish ([221a7a7](https://github.com/brandonocasey/rom-weaver/commit/221a7a71590c2c925cf64bde606f657a87cdf67a))
* **react:** pin output step and slim dock on mobile ([143ac41](https://github.com/brandonocasey/rom-weaver/commit/143ac412b9ce205a56dd17db87aa28541f0ef11d))
* **react:** plan-driven output verification line ([33fc898](https://github.com/brandonocasey/rom-weaver/commit/33fc89824091ed6764830be1b5937de03fffa979))
* **react:** plan-fed ROM Expected group + base-conflict notice ([e03b363](https://github.com/brandonocasey/rom-weaver/commit/e03b363771a3c8decc568e38d1142ac01b8273f7))
* **react:** plan-mode chain validation ([0ec8365](https://github.com/brandonocasey/rom-weaver/commit/0ec8365b27ea237e8d0ab00607353195ff94bca0))
* **react:** refine responsive apply workflow ([92fd5b3](https://github.com/brandonocasey/rom-weaver/commit/92fd5b3b8840870a3d6be9ff86fef6c136e08e45))
* **react:** remove report-issue button from log dialog ([2a6630d](https://github.com/brandonocasey/rom-weaver/commit/2a6630d1f49819fdd07ce311a53193aaf343b36e))
* **react:** rename apply workflow to weave ([bd22716](https://github.com/brandonocasey/rom-weaver/commit/bd22716bfa6c9a5cb486cd633d72c83c2a39d8af))
* **react:** rename the apply tab to weave with bundle-forward hero copy ([24aa367](https://github.com/brandonocasey/rom-weaver/commit/24aa36780dea3f2f204661410f869b4fc7f06d30))
* **react:** show bundle package as apply options readout ([e24b0a3](https://github.com/brandonocasey/rom-weaver/commit/e24b0a3094ad1cc7d4400313ffbf5b1ebf95b810))
* **react:** show bundle package dropdown in output options synced to settings ([0a5a25b](https://github.com/brandonocasey/rom-weaver/commit/0a5a25b5672cc97a8df60cf4c95badf242880351))
* **react:** show card-like ghost steps on desktop ([0f3aef9](https://github.com/brandonocasey/rom-weaver/commit/0f3aef9a748e9920c404b8f6b8b3f1726cff3ea7))
* **react:** structured fault well for failed patch validation ([b91e3ce](https://github.com/brandonocasey/rom-weaver/commit/b91e3ce8f9286e5b43c3cc89662364e8febcc780))
* **react:** two-column wide-bench layout ([c3db8cb](https://github.com/brandonocasey/rom-weaver/commit/c3db8cb89c1e140512fc1a1ea7c8be71a67fa5f7))
* **react:** unify header chrome and drop footer ([108abbb](https://github.com/brandonocasey/rom-weaver/commit/108abbb1c8545bd729143e68c000a0ecdcfd19ee))
* **react:** unify patch checks into one editable drawer, drop bundle-author mode ([00fa1fa](https://github.com/brandonocasey/rom-weaver/commit/00fa1fa4b28dd688556c1a5913ccc9b3643b1bc9))
* **react:** unify patch meta control slot ([05dd16b](https://github.com/brandonocasey/rom-weaver/commit/05dd16bdc012af797d8a455989e679f603f4db50))
* **react:** verify entered patch checks against the ROM ([53699a8](https://github.com/brandonocasey/rom-weaver/commit/53699a8150bd50b00142cc51c9ff5479e3af1eab))
* rename manifests to bundles ([d77b897](https://github.com/brandonocasey/rom-weaver/commit/d77b8971097f3fe74c76689283db206157e5887e))
* **wasm:** forward configurable log levels ([8dc45c2](https://github.com/brandonocasey/rom-weaver/commit/8dc45c223b8718b6c73e4a58cf6238ff4a8c1c10))
* **wasm:** raise linear memory ceiling to 4gib ([2ada45c](https://github.com/brandonocasey/rom-weaver/commit/2ada45c51a9111275dcbbc6327dfe7ec71c51c5c))
* **webapp:** add create sample assets ([#63](https://github.com/brandonocasey/rom-weaver/issues/63)) ([5843528](https://github.com/brandonocasey/rom-weaver/commit/5843528b840ae0eeb136c45dd3a2213ab1726608))
* **webapp:** add first weave demo ([fdf0b2e](https://github.com/brandonocasey/rom-weaver/commit/fdf0b2e3aa72c461d72a11eba25c6df5cbc16ee5))
* **webapp:** adopt renamed CLI arg wire fields ([3a350b7](https://github.com/brandonocasey/rom-weaver/commit/3a350b77b4e18464d6c13f0d6dedd85df425c59e))
* **webapp:** channel identity + selectable accent themes ([b0b510e](https://github.com/brandonocasey/rom-weaver/commit/b0b510ef486aca5746959e6c9baaefb260509263))
* **webapp:** clarify patch preflight ([10f84eb](https://github.com/brandonocasey/rom-weaver/commit/10f84eb6fbcfacaace9671678e9fd1ffe16f5a2a))
* **webapp:** improve patch selection dialog ([394b180](https://github.com/brandonocasey/rom-weaver/commit/394b180887a0ce48144fac8b43db067e9cb09e5a))
* **webapp:** re-dye the logo per accent and per-channel app icons ([e704e68](https://github.com/brandonocasey/rom-weaver/commit/e704e681fa988ad88fea0856385b7ddc371b8ef1))
* **webapp:** redirect www to the bare apex ([7175fe6](https://github.com/brandonocasey/rom-weaver/commit/7175fe6e0b6428d69c874919a9f1bc78195ad2f9))
* **webapp:** relabel donate link as tip ([c4aa94f](https://github.com/brandonocasey/rom-weaver/commit/c4aa94f836214b7919ec6894c3b322362c172e08))
* **webapp:** replace a patch from an archive ([a9e9049](https://github.com/brandonocasey/rom-weaver/commit/a9e9049cddffc13d3e1fecc638bd18cf503ba2e3))
* **webapp:** show accent colours as swatches, drop the channel URL override ([1aaf26b](https://github.com/brandonocasey/rom-weaver/commit/1aaf26b2d3f4bb19d5dbcbba8176f80cd3892a13))
* **webapp:** virtualize log dialog trace list ([4f34205](https://github.com/brandonocasey/rom-weaver/commit/4f3420583635310348982440bba78414c1c2aac9))
* **webapp:** warn on doubled output extension ([f1bea83](https://github.com/brandonocasey/rom-weaver/commit/f1bea83f8bd210593cac833eb8ad2c810eb394eb))


### Bug Fixes

* **app:** gate bundle entry outputChecks to chain-prefix selections ([567ed81](https://github.com/brandonocasey/rom-weaver/commit/567ed810f4548d3eb21bc5589c362350196b9702))
* **app:** verify no-evidence patches against base ([dd5668a](https://github.com/brandonocasey/rom-weaver/commit/dd5668a0aee7e7a15f819d77a03b33b62b99be2e))
* **browser:** stabilize workflow staging ([eba0510](https://github.com/brandonocasey/rom-weaver/commit/eba0510cb2874f10ddac67079a34f8d2ef8370ed))
* **bundle:** host schema $id on github pages ([e5be829](https://github.com/brandonocasey/rom-weaver/commit/e5be829b90a3ae91f97674f57825eb373ee892a6))
* **bundle:** point schema $id at rom-weaver.com ([4ada54f](https://github.com/brandonocasey/rom-weaver/commit/4ada54f39b3b3a9dd0abaeefc24719d7cf02f3eb))
* **cargo:** make workspace crates publishable ([#24](https://github.com/brandonocasey/rom-weaver/issues/24)) ([1b87942](https://github.com/brandonocasey/rom-weaver/commit/1b87942e00734c0caba0f5b6da79984f59682b27))
* **cargo:** restore xdvdfs dev-dependencies dropped by publish metadata ([8d75a39](https://github.com/brandonocasey/rom-weaver/commit/8d75a39892d2e392576a84d14e3a9338daae10a5))
* **chd:** bound split checksum workers ([2e95883](https://github.com/brandonocasey/rom-weaver/commit/2e9588368f8985bf5909c89b1b85454c88703711))
* **checksum:** corroborate snes copier header detection ([5a12cbe](https://github.com/brandonocasey/rom-weaver/commit/5a12cbe7daa76bb1ea2a4a4b5b495bc15c8a4bee))
* **ci:** drop --offline from third-party license metadata ([535299b](https://github.com/brandonocasey/rom-weaver/commit/535299bd0bff24197574506a729c300f6e7212c0))
* **ci:** let the Rust gate cancel with the run instead of failing ([#60](https://github.com/brandonocasey/rom-weaver/issues/60)) ([437353b](https://github.com/brandonocasey/rom-weaver/commit/437353b61dbe9dd3fa1e9f5feff46a4bc14e62f4))
* **ci:** match cloudflare already-exists error code 8000002 ([a990607](https://github.com/brandonocasey/rom-weaver/commit/a990607822db4ac395773590a6f18d63158b5e3a))
* **ci:** repair the pipeline from toolchain provisioning through e2e ([#13](https://github.com/brandonocasey/rom-weaver/issues/13)) ([670adab](https://github.com/brandonocasey/rom-weaver/commit/670adabbe297fe97050d8b1282df12b4f7dfcf26))
* **ci:** resolve Windows CLI binaries ([354adc7](https://github.com/brandonocasey/rom-weaver/commit/354adc776be41c57883edba2fe5ef10002a0b29d))
* **ci:** unbreak npm ci and the release workflow's pre-checkout gh calls ([#31](https://github.com/brandonocasey/rom-weaver/issues/31)) ([e945c2a](https://github.com/brandonocasey/rom-weaver/commit/e945c2abcb5822f4149720cf617b5e53560d4beb))
* **ci:** use cross-spawn for npm publishing ([cfc1e9b](https://github.com/brandonocasey/rom-weaver/commit/cfc1e9b3d6a0773ff62a6551ddf0236b022ed87d))
* **ci:** use npm.cmd on Windows ([0edab6a](https://github.com/brandonocasey/rom-weaver/commit/0edab6ab1fce39f2c3c59ffbba1906386e078c03))
* **cli:** align smoke and man packaging ([4a1ab01](https://github.com/brandonocasey/rom-weaver/commit/4a1ab0169dca3aea826063e9ada45cbdfebe5726))
* **cli:** migrate remaining wasm payloads, scripts, and expect/assume edges ([4ad7de3](https://github.com/brandonocasey/rom-weaver/commit/4ad7de386a480fc7a50493d83d08a85bf1e5ba19))
* **cli:** reject patch output aliases ([d4cf798](https://github.com/brandonocasey/rom-weaver/commit/d4cf798b6e1d71dc2750cd675af180b7b5e8357d))
* **cli:** silence bundle context warning ([7b53012](https://github.com/brandonocasey/rom-weaver/commit/7b53012a95ffdda842668f0077ad35a34aaf8cc5))
* **cli:** update user-facing strings that named removed flags ([5a9e7e2](https://github.com/brandonocasey/rom-weaver/commit/5a9e7e2bf165fac677934c5dd277093b82111375))
* **config:** exclude vendored rust from fmt gate ([9f38de5](https://github.com/brandonocasey/rom-weaver/commit/9f38de516089297565e78a52af0f02845240fec8))
* **containers:** make extraction transactional ([abf0c6e](https://github.com/brandonocasey/rom-weaver/commit/abf0c6e10c6bd0542935337f512031d654c88ef8))
* **core:** report compression worker panics ([ba2d92d](https://github.com/brandonocasey/rom-weaver/commit/ba2d92d2aab783b2a432735467f19b8daf125238))
* **deps:** restore vendor submodule gitlinks ([6c737be](https://github.com/brandonocasey/rom-weaver/commit/6c737be0f3efe28be79086b9c3f62e8d9d3364f4))
* **docker:** let the CLI image run as any --user ([7d01bec](https://github.com/brandonocasey/rom-weaver/commit/7d01beccef74ae0cf6ca790755fe4b0a9340d4a2))
* **docker:** make the build caches actually cache ([#46](https://github.com/brandonocasey/rom-weaver/issues/46)) ([c0f913b](https://github.com/brandonocasey/rom-weaver/commit/c0f913b129bed0c3be8140d4c3e5b6c69c893795))
* **docker:** set pipefail for piped builder RUNs ([e42bc80](https://github.com/brandonocasey/rom-weaver/commit/e42bc80b1d8e17b51093720956eb7aa051bbef6a))
* **docs:** stop doctoc rewriting non-markdown files ([e3f09b2](https://github.com/brandonocasey/rom-weaver/commit/e3f09b2cf2d12f40c2b337ba923a87280d4ab0be))
* **e2e:** pass inputs with explicit flags ([5c58a6c](https://github.com/brandonocasey/rom-weaver/commit/5c58a6cf1ccee2f8ecb492520f2392a549ff6f4c))
* **gdrom:** harden ISO writer layout ([e4b34cd](https://github.com/brandonocasey/rom-weaver/commit/e4b34cd5843b434fc9efd5c4c38c5ec4211a7572))
* **libarchive:** relay 7z LZMA2 MT progress while a drain waits on a worker ([#61](https://github.com/brandonocasey/rom-weaver/issues/61)) ([2dd0011](https://github.com/brandonocasey/rom-weaver/commit/2dd0011c6f157fb4805f1b85e036dd85e801e8a0))
* **metadata:** normalize author name ([2464b90](https://github.com/brandonocasey/rom-weaver/commit/2464b905a72a68c4a3ff556da1e670c54e54cc8f))
* **nod:** resync vendored fork with upstream, dropping read-on-main ([3b982cf](https://github.com/brandonocasey/rom-weaver/commit/3b982cfbcc0af1148a2b6ef054307a84af9465d4))
* **prototype:** refine narrow layout ([73e3605](https://github.com/brandonocasey/rom-weaver/commit/73e360536cd4955de3fa4f0f3e86688dc25ef9de))
* **pwa:** serialize COEP mode hydration ([2d25aeb](https://github.com/brandonocasey/rom-weaver/commit/2d25aebd81ea60d469977a6bb6b5a7c7a864e238))
* **react:** anchor update banner to measured dock height ([440839a](https://github.com/brandonocasey/rom-weaver/commit/440839a2ee26f58fc458546b73082a26188dbe79))
* **react:** avoid dead iOS save fallback ([aac1aea](https://github.com/brandonocasey/rom-weaver/commit/aac1aea1984dab3fad75db3b1cb944b05283c774))
* **react:** clarify empty workflow motion ([53ba085](https://github.com/brandonocasey/rom-weaver/commit/53ba08501d21535b68de97217510d4a2051039f4))
* **react:** clarify output header mode ([c52cb5d](https://github.com/brandonocasey/rom-weaver/commit/c52cb5d7de3da274117c4903f0a6a541e86c0509))
* **react:** cluster mobile masthead tools, 44px touch targets ([a814786](https://github.com/brandonocasey/rom-weaver/commit/a81478602ae3b1d29f4e95ee1ae163fc6c3de4a0))
* **react:** commit pointer reorders reliably ([c711442](https://github.com/brandonocasey/rom-weaver/commit/c7114429786fe3c1f00584bae55b0e75d020de83))
* **react:** drop empty patch options drawers outside bundle-edit mode ([cebc6a4](https://github.com/brandonocasey/rom-weaver/commit/cebc6a43b0324f394f5dcd56a8f5e00b98d4077e))
* **react:** fall back to a generic drop-input label ([fac1399](https://github.com/brandonocasey/rom-weaver/commit/fac13992d0022102b0a54e2dbbe80cec063027d1))
* **react:** fit label and hash on one line at 300px ([bca426c](https://github.com/brandonocasey/rom-weaver/commit/bca426cb3b07e9b4160ed7f9e9b9efd3211cd6fd))
* **react:** flatten hero drop-zone crossfade on tab switch ([b2f4785](https://github.com/brandonocasey/rom-weaver/commit/b2f4785b68aa0e77826caeca5b1346a65b56ed82))
* **react:** gate nested chd split ([67db530](https://github.com/brandonocasey/rom-weaver/commit/67db530ba006c8d931658da41c91ef5dad34f1c5))
* **react:** harden runner lifecycle ([e66bddc](https://github.com/brandonocasey/rom-weaver/commit/e66bddc78c03fd8a9a5a6792fa1ad6fdaf21539f))
* **react:** header pin on the meta line, themed check add/remove, edits re-verify ([4dd65fc](https://github.com/brandonocasey/rom-weaver/commit/4dd65fcab94cf0645118f2f01fd9a674f05e0c91))
* **react:** hide internal operations scratch dir from surfaced paths ([b6621b8](https://github.com/brandonocasey/rom-weaver/commit/b6621b8a579727aba89497757c360f29020ac2f1))
* **react:** hold long hashes to one line ([c0578f8](https://github.com/brandonocasey/rom-weaver/commit/c0578f8ea5fc7d14a230257aa908ff9cbca8ef52))
* **react:** inset checks chip and hint from frame ([163d786](https://github.com/brandonocasey/rom-weaver/commit/163d786eb936626dd8c504f10685221303ce2f02))
* **react:** isolate ios wasm workers ([46538f4](https://github.com/brandonocasey/rom-weaver/commit/46538f41eb4da37e22ed84e031e3491f414daf32))
* **react:** isolate runtime output lifetimes ([3b8faae](https://github.com/brandonocasey/rom-weaver/commit/3b8faaed3556aeaf98bf4cb1f98fd38c94b413b0))
* **react:** keep help popovers visible ([3293019](https://github.com/brandonocasey/rom-weaver/commit/329301905af585f045edcd8d548d9bb26766ffba))
* **react:** keep mobile update toast in flow ([652ed93](https://github.com/brandonocasey/rom-weaver/commit/652ed93d4eee72fabb732dcb2e37b0f605232fc5))
* **react:** keep staged patch names visible ([4edde8f](https://github.com/brandonocasey/rom-weaver/commit/4edde8fd7dda169b2340fb7288f5bd5b8ac53858))
* **react:** label bundle action format ([961c9db](https://github.com/brandonocasey/rom-weaver/commit/961c9db1a81256ef5bf6ecfefbcb90835cf48a88))
* **react:** ladder down configured shared-memory max ([78477c1](https://github.com/brandonocasey/rom-weaver/commit/78477c18c3c36fd6f6f88a3cf7e28707858db0b7))
* **react:** limit quota error context ([25acbc0](https://github.com/brandonocasey/rom-weaver/commit/25acbc032af3d979a32956b3caf90bb73050ee4a))
* **react:** match paired BYTES check seam to row edges ([6dd6904](https://github.com/brandonocasey/rom-weaver/commit/6dd690436e028f601fd675998b66bfe2e7c2e995))
* **react:** meet WCAG 2.2 target-size + contrast in patch UI ([366ced3](https://github.com/brandonocasey/rom-weaver/commit/366ced3b8a8e1e8167504bd5d6ac16c89eb0fb89))
* **react:** move mobile nav to masthead ([cf21be1](https://github.com/brandonocasey/rom-weaver/commit/cf21be1b6979e6267786b6998505b9d4d07b7f7e))
* **react:** move Select all toolbar to bottom of patch-select modal ([07c52f3](https://github.com/brandonocasey/rom-weaver/commit/07c52f3f9055c27f72319ac7f1d140892448f367))
* **react:** own OPFS-backed source lifetimes ([51ad4f5](https://github.com/brandonocasey/rom-weaver/commit/51ad4f55a76851f8884e262833cc54d164ed2959))
* **react:** pair short expected-rom check rows like the resolved card ([bfa7f40](https://github.com/brandonocasey/rom-weaver/commit/bfa7f4099520add533c51f348a2096274de2f6a2))
* **react:** polish pinned output step and output-name alignment ([a7d3267](https://github.com/brandonocasey/rom-weaver/commit/a7d326752b9201ec1d469a021432a27ddca98535))
* **react:** preserve staged source identity ([7861299](https://github.com/brandonocasey/rom-weaver/commit/7861299a2a4b3e6029fabdc55d3f33a95cc8737a))
* **react:** reconcile strict lint rebase ([367ae8b](https://github.com/brandonocasey/rom-weaver/commit/367ae8ba6de1ce99708862fc1550f06d4bb2c2d2))
* **react:** recover dropped files without directory entries ([e4613d8](https://github.com/brandonocasey/rom-weaver/commit/e4613d85c09a9a1485e9ed35b9158a3a4ba46840))
* **react:** rename output for enabled patches ([467f96e](https://github.com/brandonocasey/rom-weaver/commit/467f96e9a39c6a6adb06a6683d75f34f4063e2ec))
* **react:** report active extraction time ([99d5400](https://github.com/brandonocasey/rom-weaver/commit/99d5400ef31fe18e96f7aa7106803082983e7c76))
* **react:** satisfy biome defaults ([73c916b](https://github.com/brandonocasey/rom-weaver/commit/73c916b7f6eea0575012193441cbec912ad0e2c9))
* **react:** satisfy strict lint checks ([b0fb057](https://github.com/brandonocasey/rom-weaver/commit/b0fb05736c8f3dd54d76653013796207b6aa6fcc))
* **react:** serialize apply drop routing ([1f4f008](https://github.com/brandonocasey/rom-weaver/commit/1f4f008970ea9e3959e2e8d13fe9bdce2711bf73))
* **react:** share the url hash between the tab router and bundle-edit mode ([881462e](https://github.com/brandonocasey/rom-weaver/commit/881462e9b52e1b34c5f00c80020b012311926d71))
* **react:** sharpen weave hero copy to decompressed-rom + download framing ([0c5df9e](https://github.com/brandonocasey/rom-weaver/commit/0c5df9e547a553f78fa2fca52866e1622b302b17))
* **react:** shorten build version display ([baac954](https://github.com/brandonocasey/rom-weaver/commit/baac954c707ccaba15858e290128fbd1813d0b85))
* **react:** show extract chain for bundle inputs ([29297e8](https://github.com/brandonocasey/rom-weaver/commit/29297e874c2872a090802fdbd3fbff9cb021af77))
* **react:** stabilize browser input staging ([089c81c](https://github.com/brandonocasey/rom-weaver/commit/089c81ce711bba20792769dacce05ae10af7992d))
* **react:** stop ios lag and view-transition flicker ([5b5b6fb](https://github.com/brandonocasey/rom-weaver/commit/5b5b6fbb2c2342b5c8899d6d69c042c03989293a))
* **react:** stop wiping shared OPFS storage ([2dcad83](https://github.com/brandonocasey/rom-weaver/commit/2dcad8380475765b34de6e4d2729595a6fb15bd5))
* **react:** strip operations scratch dir from patch selection breadcrumbs ([d0f024e](https://github.com/brandonocasey/rom-weaver/commit/d0f024e49bb903b3dd50da3c55ba073dc5713aab))
* **react:** unify check-value sizing, hold one line at 300px ([62afeff](https://github.com/brandonocasey/rom-weaver/commit/62afeff800e2ea7f9d6693e68709fd9cc990dbda))
* **react:** unify form control text size on ios ([a78e69e](https://github.com/brandonocasey/rom-weaver/commit/a78e69e72c86823ca4b3cc44cd2ed804140ce3db))
* **react:** update project links ([1b0c597](https://github.com/brandonocasey/rom-weaver/commit/1b0c5978876e3a25f4568d2a6f934efbb27abea2))
* **react:** use server.ws for vite hmr options ([3a4d11b](https://github.com/brandonocasey/rom-weaver/commit/3a4d11b6f99e294848a59169fe663b83c1f2f8a5))
* **react:** widen single patch card ([34233f0](https://github.com/brandonocasey/rom-weaver/commit/34233f03cbf396320232188b143ed358d2594dad))
* **release:** aggregate prerelease changelogs ([#22](https://github.com/brandonocasey/rom-weaver/issues/22)) ([421618f](https://github.com/brandonocasey/rom-weaver/commit/421618f8df984ce87baf8f3d46c47a0bf1947821))
* **release:** download draft checksums ([c8202a1](https://github.com/brandonocasey/rom-weaver/commit/c8202a1853b2ba5fc3f37f2164e0fac19897217e))
* **release:** keep prereleases off latest for npm and docker ([651c1ac](https://github.com/brandonocasey/rom-weaver/commit/651c1ac78c066a4f9607eef7891dcd6dc073a35d))
* **release:** keep webapp archives raw ([#73](https://github.com/brandonocasey/rom-weaver/issues/73)) ([c1f62b8](https://github.com/brandonocasey/rom-weaver/commit/c1f62b8064add58ce5af93c348836c47d3c65ead))
* **release:** name the prerelease channel beta everywhere ([401c105](https://github.com/brandonocasey/rom-weaver/commit/401c105312c80b75180cc7b3f51952cb5ac951e3))
* **release:** retry draft checksum discovery ([dd61c61](https://github.com/brandonocasey/rom-weaver/commit/dd61c61d851cd810723ff1cd68147065731d44aa))
* resolve open CodeQL security alerts ([#29](https://github.com/brandonocasey/rom-weaver/issues/29)) ([43f49fd](https://github.com/brandonocasey/rom-weaver/commit/43f49fde351149c8f201f426754717c2152dadbf))
* **rust:** remove lint suppression debt ([6064640](https://github.com/brandonocasey/rom-weaver/commit/6064640cc3e216bca51a28323b3c6de5ba62d733))
* **vendor:** repair vendored test targets exposed by workspace membership ([12c6b91](https://github.com/brandonocasey/rom-weaver/commit/12c6b91f1d06f4582b8cc22c5f5bba9d64046ec3))
* **wasm:** add multi-select host import ([c624824](https://github.com/brandonocasey/rom-weaver/commit/c6248245b4d3a065c5ec17f7215efdefaba7a1c9))
* **webapp:** align log header controls ([6e5ae23](https://github.com/brandonocasey/rom-weaver/commit/6e5ae2350be5e9d7f2bd17edc2d99647227d93ac))
* **webapp:** cancel pending-drop timers on unmount ([#49](https://github.com/brandonocasey/rom-weaver/issues/49)) ([aba587d](https://github.com/brandonocasey/rom-weaver/commit/aba587d0e1541d8da5722740ecfa4d37748a31fa))
* **webapp:** compress the generated service worker ([abfb014](https://github.com/brandonocasey/rom-weaver/commit/abfb0149084d68d565201509b8471e864236065d))
* **webapp:** derive nested thread worker URL from the worker's own script ([#30](https://github.com/brandonocasey/rom-weaver/issues/30)) ([e04e8fd](https://github.com/brandonocasey/rom-weaver/commit/e04e8fd2e6ebc1e2d9c1dea36b73c7a22bbe1d55))
* **webapp:** drop CNAME from the static asset copy list ([3e0ab2e](https://github.com/brandonocasey/rom-weaver/commit/3e0ab2e75bd92022998f8d42f542b949bccc0d60))
* **webapp:** emit gzip siblings alongside brotli ([5fd2e07](https://github.com/brandonocasey/rom-weaver/commit/5fd2e07db1e33800614429de6193c9e6e3e716b9))
* **webapp:** group discs during staging ([c583163](https://github.com/brandonocasey/rom-weaver/commit/c583163a89d7a051984e43052ecd0edc3289d6f5))
* **webapp:** keep chained patch verdicts through readiness ([0825c43](https://github.com/brandonocasey/rom-weaver/commit/0825c43e835bba48b272e2781238a19560be997f))
* **webapp:** keep log actions right aligned ([5b80433](https://github.com/brandonocasey/rom-weaver/commit/5b80433ea55d64316c4e038f5dad67628f30e552))
* **webapp:** keep progress cancel off the bar on phones ([334e703](https://github.com/brandonocasey/rom-weaver/commit/334e7033d532c8253b8fa9df16a66ca206f7c891))
* **webapp:** move disc checksum timing ([3a957ad](https://github.com/brandonocasey/rom-weaver/commit/3a957adf6fe5d19952513ba8ec2cff793b988da4))
* **webapp:** patch brace-expansion DoS advisories ([e7be870](https://github.com/brandonocasey/rom-weaver/commit/e7be87020f941bf6379502b0d2ddb2879517bf9d))
* **webapp:** preserve patchless output extension ([82ddaf9](https://github.com/brandonocasey/rom-weaver/commit/82ddaf92fbb769a8c506b7356257b8a792224e74))
* **webapp:** preserve staging fallbacks ([37c7847](https://github.com/brandonocasey/rom-weaver/commit/37c7847b7fd7abccfd1b114c0fd7afe8436dd3ae))
* **webapp:** prevent duplicate validation ([c2d4326](https://github.com/brandonocasey/rom-weaver/commit/c2d43264cf857a7508d90591fe96100546b8e875))
* **webapp:** regenerate first-weave sample at bundle v1 ([f7948b0](https://github.com/brandonocasey/rom-weaver/commit/f7948b009bacb08d71bac841db5138e6b82d5549))
* **webapp:** restore Create tab label ([1219dbe](https://github.com/brandonocasey/rom-weaver/commit/1219dbe39a73298e423cbc7b44c6817881824985))
* **webapp:** retire stale download when new files are dropped ([bc83d2f](https://github.com/brandonocasey/rom-weaver/commit/bc83d2fe63ce13051140398587793e4ea92e1eb7))
* **webapp:** retry OPFS removal while a handle is closing ([59644dc](https://github.com/brandonocasey/rom-weaver/commit/59644dc2d657fc6c290845866ebfb2cd453d9060))
* **webapp:** settle bundle verification ([fa57fa9](https://github.com/brandonocasey/rom-weaver/commit/fa57fa98cdda27c1bb8ac46be270039f78bb167c))
* **webapp:** show extracted files in drawer ([5b41a02](https://github.com/brandonocasey/rom-weaver/commit/5b41a0289724554903e22f31f16a115e8a3b551d))
* **webapp:** stack create sources and seat the swap hinge ([b5788ca](https://github.com/brandonocasey/rom-weaver/commit/b5788cad01d2d054873ee188afb08ee69a7049df))
* **webapp:** trace page-wide file drops ([8c68498](https://github.com/brandonocasey/rom-weaver/commit/8c68498a8450f393457121fa7a46e72b0ed15370))


### Performance Improvements

* **app:** batch independent patch validation into one wasm call ([c5a7063](https://github.com/brandonocasey/rom-weaver/commit/c5a7063a354a5876aa774cc34832ea1dd2ad46c1))
* **app:** skip container probe cascade for identified patch entries ([da5bd83](https://github.com/brandonocasey/rom-weaver/commit/da5bd8333f0fc65fa4c3f9cb280ee012de5a4c4c))
* **ci:** cache nightly wasm artifact ([3d8c290](https://github.com/brandonocasey/rom-weaver/commit/3d8c2900a632608bfb334fccddedaecacc682300))
* **ci:** shorten required workflow path ([7512274](https://github.com/brandonocasey/rom-weaver/commit/7512274f7805089d23610b960a3b12b608854854))
* **ci:** split macOS and webapp jobs off the critical path ([#62](https://github.com/brandonocasey/rom-weaver/issues/62)) ([ff4fa53](https://github.com/brandonocasey/rom-weaver/commit/ff4fa5338922a4924156623dacb920fd65d13a31))
* **core:** cache shared file blocks ([734df40](https://github.com/brandonocasey/rom-weaver/commit/734df40a1406f942aece88f006e56151b59e3054))
* **react:** defer mobile runner eviction until work drains ([d60f4ac](https://github.com/brandonocasey/rom-weaver/commit/d60f4ac2b2b05afc8bffce9686e8e05996e125c0))
* **react:** release idle warmup runner ([d143018](https://github.com/brandonocasey/rom-weaver/commit/d1430186d070fd25ab2e91bb12c6b0b4a5a169b5))
* **react:** reuse warm wasm runner for light ops on apple mobile ([98f6dc8](https://github.com/brandonocasey/rom-weaver/commit/98f6dc8b0b0bb1314693499bf31007731ea154a2))
* **react:** skip deep validation for disabled patches ([48f8607](https://github.com/brandonocasey/rom-weaver/commit/48f86070c59b7219f2e4a5c1d1e14a8e8ad6db1a))
* **release:** reuse native build artifacts ([c5e5836](https://github.com/brandonocasey/rom-weaver/commit/c5e58367dcb0c0f6865f00d1a8d0958dd24c6d40))
* **release:** reuse tested wasm artifact ([524ec78](https://github.com/brandonocasey/rom-weaver/commit/524ec78209425711a821674e56af32f2c259882a))
* **webapp:** re-stage only the swapped patch on replace ([1b8f550](https://github.com/brandonocasey/rom-weaver/commit/1b8f5502151315c1aa5599d6de4e215c5cab5641))
* **webapp:** reduce first-drop latency ([a36b5b3](https://github.com/brandonocasey/rom-weaver/commit/a36b5b383512622efd5e15c769834053aa4264a1))


### Reverts

* **ci:** drop the Windows Rust toolchain cache ([#56](https://github.com/brandonocasey/rom-weaver/issues/56)) ([#58](https://github.com/brandonocasey/rom-weaver/issues/58)) ([9cc557a](https://github.com/brandonocasey/rom-weaver/commit/9cc557a49036cd3c72d5f475ed788e880012be94))
* **nod:** remove split codec gates ([2490c37](https://github.com/brandonocasey/rom-weaver/commit/2490c3721b781bf1c9ebfc38d47a7863ee14b388))
* **react:** drop pinned mobile output step ([ffa5371](https://github.com/brandonocasey/rom-weaver/commit/ffa53717eeaa4e3092c0c14fa54763ee21267a5d))


### Documentation

* **readme:** mark 0.6.3 first public release ([58a3351](https://github.com/brandonocasey/rom-weaver/commit/58a3351d4824ef3b81afddc45a9c2e7f192158e3))
* **readme:** mark 0.6.4 first public release ([09c29a5](https://github.com/brandonocasey/rom-weaver/commit/09c29a5ddabb13ff590edfd6ad379b8588d9fa55))


### Code Refactoring

* **cli:** unify arg structs, filter enum, expect/assume tokens ([f2ccf9e](https://github.com/brandonocasey/rom-weaver/commit/f2ccf9e55472715f593f1fe6e6b66b1c588dedbc))
* **webapp:** rename workerThreads to threads ([443604f](https://github.com/brandonocasey/rom-weaver/commit/443604fe8f1cb98a3ac68c154955464e089c42e4))


### Continuous Integration

* **release:** build releases as drafts so immutability works ([#44](https://github.com/brandonocasey/rom-weaver/issues/44)) ([30478f6](https://github.com/brandonocasey/rom-weaver/commit/30478f60e397c703f560514f4f4e0a70f04a3f76))

## [0.6.5](https://github.com/brandonocasey/rom-weaver/compare/v0.6.4...v0.6.5) (2026-07-22)


### ⚠ BREAKING CHANGES

* **bundle:** reset bundle format to v1
* **cli:** unify arg structs, filter enum, expect/assume tokens
* **webapp:** the React form components' workerThreads prop is now threads.
* rename manifests to bundles

### Features

* **app:** basis-aware chain verification at apply time ([c50fc06](https://github.com/brandonocasey/rom-weaver/commit/c50fc06de47821cee388080a522b3de9c972c1fb))
* **app:** detect bundles by content not filename ([fda5e2f](https://github.com/brandonocasey/rom-weaver/commit/fda5e2f4f728ceea4df1db1098f0490cc4194e35))
* **app:** per-patch basis field in the bundle schema (v2) ([18ac390](https://github.com/brandonocasey/rom-weaver/commit/18ac390b444d91242808af44c2473d41160c7a68))
* **app:** verification planner + patch-validate --plan ([c53d073](https://github.com/brandonocasey/rom-weaver/commit/c53d073ca02f8111d5d925ddbe32df4b4abae8f0))
* **bundle:** preserve metadata on replacement ([a69cf5e](https://github.com/brandonocasey/rom-weaver/commit/a69cf5e97676568e859a862b82c24fafb2ca072f))
* **bundle:** reset bundle format to v1 ([91abe6f](https://github.com/brandonocasey/rom-weaver/commit/91abe6fcca8e424dbc833abcabece54bae19c6f9))
* **cargo:** publish workspace crates ([92135f9](https://github.com/brandonocasey/rom-weaver/commit/92135f9a9da456038eb026e591fe3b042b8a1018))
* **ci:** add pull request preview deployments ([5386f6f](https://github.com/brandonocasey/rom-weaver/commit/5386f6fdf16163de06e48542b051a7e675bcf63f))
* **ci:** cascade webapp deploys down the channel ladder ([521e696](https://github.com/brandonocasey/rom-weaver/commit/521e6960d272efb89bc8d4dbc967885af115e67b))
* **cli:** accept '-' stdin input for checksum and probe ([aedb4cc](https://github.com/brandonocasey/rom-weaver/commit/aedb4ccd78ebafb6053651b085e314d62e44a013))
* **cli:** add --color/--no-color, completions, unify entry ([b88bfba](https://github.com/brandonocasey/rom-weaver/commit/b88bfba5298f3e53e352887b516b3bf3c3f5f583))
* **cli:** add configurable log levels ([13a7775](https://github.com/brandonocasey/rom-weaver/commit/13a77754bfb02fbb621752bfaa1aac2ae3e06950))
* **cli:** add dependency trace flag ([a98891f](https://github.com/brandonocasey/rom-weaver/commit/a98891ffa5f0d32943267c8cb42bc5a94fdc8d50))
* **cli:** add prebuilt install methods ([23a2197](https://github.com/brandonocasey/rom-weaver/commit/23a2197ed6b848d85e1bfec3cf3cda96fcf62c17))
* **cli:** add weave alias for patch apply ([4653c0e](https://github.com/brandonocasey/rom-weaver/commit/4653c0e02102b94830bade3ec515b1529d12d9d4))
* **cli:** preflight input and output access ([f757fd9](https://github.com/brandonocasey/rom-weaver/commit/f757fd9bbd8780f1353af1b4232b4f35ecb3ea96))
* **cli:** publish native npm packages ([18544a2](https://github.com/brandonocasey/rom-weaver/commit/18544a27b36306b21a74711c4ab5f40c1d30e204))
* **cli:** unify bundle with apply + schema authoring ([6c088a0](https://github.com/brandonocasey/rom-weaver/commit/6c088a06e64c3a0f5aca53bc4e2dca91292c8339))
* **core:** granular patch check scopes ([636c796](https://github.com/brandonocasey/rom-weaver/commit/636c796e6f9828d2b68c1e92f58c1baa9aa9ba7a))
* **core:** name the path an i/o failure blames ([f442b29](https://github.com/brandonocasey/rom-weaver/commit/f442b29708d9271d4997bb29e7d2c49e4a875317))
* **docker:** publish major series tag from 1.0.0 on ([1bed0f0](https://github.com/brandonocasey/rom-weaver/commit/1bed0f02a7323f335ef9152338b4c5a499f4b309))
* **manifest:** reuse staged export sources ([4836b8d](https://github.com/brandonocasey/rom-weaver/commit/4836b8d08b8ab717c6c7a5c9ed35461d24c4bfa4))
* **patch:** add editable patch version/author metadata ([a3598e2](https://github.com/brandonocasey/rom-weaver/commit/a3598e23286d093801adb3b34bb47a6e67172c49))
* **patch:** add format-aware preflight ([57c56ba](https://github.com/brandonocasey/rom-weaver/commit/57c56ba5e31b8863e30f4369da4ecb19352d0322))
* **patches:** add typed Solid metadata ([a6bfa29](https://github.com/brandonocasey/rom-weaver/commit/a6bfa29b5c20d23a8acadf2ad33b1440c9e23d97))
* **patches:** auto-detect N64 byte order ([0dc3afd](https://github.com/brandonocasey/rom-weaver/commit/0dc3afdbf735a4926513c1e898d9de9084e78a37))
* **patches:** report normalized whole-file endpoint metadata ([ce4bf9f](https://github.com/brandonocasey/rom-weaver/commit/ce4bf9fc5a0f3a7a4306d758213e7a8e7e7ca4bc))
* **prototype:** add ROM edge cases ([f70e9dc](https://github.com/brandonocasey/rom-weaver/commit/f70e9dcb6fb9ed03d518e4a84fb1ad13d49a5896))
* **prototype:** explore patch layout ([f883ddf](https://github.com/brandonocasey/rom-weaver/commit/f883ddfef47838355a62d242e847afa649e34bfe))
* **react:** add host OPFS ingest ([1576031](https://github.com/brandonocasey/rom-weaver/commit/1576031c42fba1ef0747f87b09f9349657fc9281))
* **react:** add license attribution to settings dialog ([c028a0b](https://github.com/brandonocasey/rom-weaver/commit/c028a0b6454b213bc4ee59cfba0f651a4c6efccf))
* **react:** add mobile-forward webapp ([f75cbc6](https://github.com/brandonocasey/rom-weaver/commit/f75cbc6b3ca3d649dc91428a51a6d3baa864b6e0))
* **react:** animate input identification ([b52a3b4](https://github.com/brandonocasey/rom-weaver/commit/b52a3b499f76ef7fdea181f84bab055268bb99de))
* **react:** author basis select + basis frozen into bundle exports ([d910b63](https://github.com/brandonocasey/rom-weaver/commit/d910b63195deb48833d8cb955cd5eb65c3240a62))
* **react:** bundle-edit mode gates authoring behind an explicit editor ([78dbf07](https://github.com/brandonocasey/rom-weaver/commit/78dbf07c3c0751c0ef879bbb5f3105c05b7b3b47))
* **react:** bytes field in patch verification and slotted expected-rom look ([c13a95c](https://github.com/brandonocasey/rom-weaver/commit/c13a95c9241b872349dae7765acefe8ffc80c8db))
* **react:** chain verdict chips + one-click order fix ([eb5e0e0](https://github.com/brandonocasey/rom-weaver/commit/eb5e0e08d7f3c7413037221d6c82428985aaeb85))
* **react:** content-probe non-canonical bundle json on drop ([19c3b79](https://github.com/brandonocasey/rom-weaver/commit/19c3b7913580881d8af1389137c7e5845e2d8849))
* **react:** edit patch name and description inline on the card in bundle-edit mode ([e3983e8](https://github.com/brandonocasey/rom-weaver/commit/e3983e8325f4c09463efff0d1907342130e58b73))
* **react:** empty-state landing hero ([e78d66a](https://github.com/brandonocasey/rom-weaver/commit/e78d66a80de792c3e0e38c7cbcd435de51b5dbff))
* **react:** fell-line drop-zone hero ([0099b8b](https://github.com/brandonocasey/rom-weaver/commit/0099b8bf3bc87613e84362b34f4b5170dc5149cd))
* **react:** fluid rhythm tokens across viewports ([8292eba](https://github.com/brandonocasey/rom-weaver/commit/8292eba841251a9cc7010191018172d9f8a6b8b5))
* **react:** format-aware bundle export action label ([a8ec95a](https://github.com/brandonocasey/rom-weaver/commit/a8ec95a6ae9fc588d5ee6727bac59d41a6202432))
* **react:** improve patch reorder controls ([017affa](https://github.com/brandonocasey/rom-weaver/commit/017affa71006314052a5e566ebba6af8410a8cd4))
* **react:** label apply timing and manifest export progress ([bbe8adc](https://github.com/brandonocasey/rom-weaver/commit/bbe8adc684ecaf39f37fc3dc207709710fc02eff))
* **react:** localize chain verification chrome + disc-track actuals fix ([3a92e34](https://github.com/brandonocasey/rom-weaver/commit/3a92e3461e1a62f10d7bda5c28b17e824ec99256))
* **react:** log startup config ([aca0ac5](https://github.com/brandonocasey/rom-weaver/commit/aca0ac55aa4d3a94909f47be81333094ec118392))
* **react:** make manifest export opt-in ([9b3fa3a](https://github.com/brandonocasey/rom-weaver/commit/9b3fa3a4b5dd5e98d84981ea77a13237758ff435))
* **react:** make manifest exports re-downloadable ([0ca013f](https://github.com/brandonocasey/rom-weaver/commit/0ca013fd6525a8769b2a475a89119a509f495799))
* **react:** mark rom rows from the chain-input patch's own checks ([a440db1](https://github.com/brandonocasey/rom-weaver/commit/a440db1914d2bb73b2d211af3461a5aca69b8346))
* **react:** masthead tool labels on wide screens ([637048d](https://github.com/brandonocasey/rom-weaver/commit/637048d32fb523f5e47b9a88b6a4af45f02a8cb3))
* **react:** morph hero into add-row on bench fill ([dfbcf33](https://github.com/brandonocasey/rom-weaver/commit/dfbcf3314272e614f9aefc2e5de11f759ebcc713))
* **react:** move patch card actions into a three-dot menu ([241b069](https://github.com/brandonocasey/rom-weaver/commit/241b06929127a7855819d770eabda69415fd1daf))
* **react:** patch card name, description, and extract polish ([221a7a7](https://github.com/brandonocasey/rom-weaver/commit/221a7a71590c2c925cf64bde606f657a87cdf67a))
* **react:** pin output step and slim dock on mobile ([143ac41](https://github.com/brandonocasey/rom-weaver/commit/143ac412b9ce205a56dd17db87aa28541f0ef11d))
* **react:** plan-driven output verification line ([33fc898](https://github.com/brandonocasey/rom-weaver/commit/33fc89824091ed6764830be1b5937de03fffa979))
* **react:** plan-fed ROM Expected group + base-conflict notice ([e03b363](https://github.com/brandonocasey/rom-weaver/commit/e03b363771a3c8decc568e38d1142ac01b8273f7))
* **react:** plan-mode chain validation ([0ec8365](https://github.com/brandonocasey/rom-weaver/commit/0ec8365b27ea237e8d0ab00607353195ff94bca0))
* **react:** refine responsive apply workflow ([92fd5b3](https://github.com/brandonocasey/rom-weaver/commit/92fd5b3b8840870a3d6be9ff86fef6c136e08e45))
* **react:** remove report-issue button from log dialog ([2a6630d](https://github.com/brandonocasey/rom-weaver/commit/2a6630d1f49819fdd07ce311a53193aaf343b36e))
* **react:** rename apply workflow to weave ([bd22716](https://github.com/brandonocasey/rom-weaver/commit/bd22716bfa6c9a5cb486cd633d72c83c2a39d8af))
* **react:** rename the apply tab to weave with bundle-forward hero copy ([24aa367](https://github.com/brandonocasey/rom-weaver/commit/24aa36780dea3f2f204661410f869b4fc7f06d30))
* **react:** show bundle package as apply options readout ([e24b0a3](https://github.com/brandonocasey/rom-weaver/commit/e24b0a3094ad1cc7d4400313ffbf5b1ebf95b810))
* **react:** show bundle package dropdown in output options synced to settings ([0a5a25b](https://github.com/brandonocasey/rom-weaver/commit/0a5a25b5672cc97a8df60cf4c95badf242880351))
* **react:** show card-like ghost steps on desktop ([0f3aef9](https://github.com/brandonocasey/rom-weaver/commit/0f3aef9a748e9920c404b8f6b8b3f1726cff3ea7))
* **react:** structured fault well for failed patch validation ([b91e3ce](https://github.com/brandonocasey/rom-weaver/commit/b91e3ce8f9286e5b43c3cc89662364e8febcc780))
* **react:** two-column wide-bench layout ([c3db8cb](https://github.com/brandonocasey/rom-weaver/commit/c3db8cb89c1e140512fc1a1ea7c8be71a67fa5f7))
* **react:** unify header chrome and drop footer ([108abbb](https://github.com/brandonocasey/rom-weaver/commit/108abbb1c8545bd729143e68c000a0ecdcfd19ee))
* **react:** unify patch checks into one editable drawer, drop bundle-author mode ([00fa1fa](https://github.com/brandonocasey/rom-weaver/commit/00fa1fa4b28dd688556c1a5913ccc9b3643b1bc9))
* **react:** unify patch meta control slot ([05dd16b](https://github.com/brandonocasey/rom-weaver/commit/05dd16bdc012af797d8a455989e679f603f4db50))
* **react:** verify entered patch checks against the ROM ([53699a8](https://github.com/brandonocasey/rom-weaver/commit/53699a8150bd50b00142cc51c9ff5479e3af1eab))
* rename manifests to bundles ([d77b897](https://github.com/brandonocasey/rom-weaver/commit/d77b8971097f3fe74c76689283db206157e5887e))
* **wasm:** forward configurable log levels ([8dc45c2](https://github.com/brandonocasey/rom-weaver/commit/8dc45c223b8718b6c73e4a58cf6238ff4a8c1c10))
* **wasm:** raise linear memory ceiling to 4gib ([2ada45c](https://github.com/brandonocasey/rom-weaver/commit/2ada45c51a9111275dcbbc6327dfe7ec71c51c5c))
* **webapp:** add create sample assets ([#63](https://github.com/brandonocasey/rom-weaver/issues/63)) ([5843528](https://github.com/brandonocasey/rom-weaver/commit/5843528b840ae0eeb136c45dd3a2213ab1726608))
* **webapp:** add first weave demo ([fdf0b2e](https://github.com/brandonocasey/rom-weaver/commit/fdf0b2e3aa72c461d72a11eba25c6df5cbc16ee5))
* **webapp:** adopt renamed CLI arg wire fields ([3a350b7](https://github.com/brandonocasey/rom-weaver/commit/3a350b77b4e18464d6c13f0d6dedd85df425c59e))
* **webapp:** channel identity + selectable accent themes ([b0b510e](https://github.com/brandonocasey/rom-weaver/commit/b0b510ef486aca5746959e6c9baaefb260509263))
* **webapp:** clarify patch preflight ([10f84eb](https://github.com/brandonocasey/rom-weaver/commit/10f84eb6fbcfacaace9671678e9fd1ffe16f5a2a))
* **webapp:** improve patch selection dialog ([394b180](https://github.com/brandonocasey/rom-weaver/commit/394b180887a0ce48144fac8b43db067e9cb09e5a))
* **webapp:** re-dye the logo per accent and per-channel app icons ([e704e68](https://github.com/brandonocasey/rom-weaver/commit/e704e681fa988ad88fea0856385b7ddc371b8ef1))
* **webapp:** redirect www to the bare apex ([7175fe6](https://github.com/brandonocasey/rom-weaver/commit/7175fe6e0b6428d69c874919a9f1bc78195ad2f9))
* **webapp:** relabel donate link as tip ([c4aa94f](https://github.com/brandonocasey/rom-weaver/commit/c4aa94f836214b7919ec6894c3b322362c172e08))
* **webapp:** replace a patch from an archive ([a9e9049](https://github.com/brandonocasey/rom-weaver/commit/a9e9049cddffc13d3e1fecc638bd18cf503ba2e3))
* **webapp:** show accent colours as swatches, drop the channel URL override ([1aaf26b](https://github.com/brandonocasey/rom-weaver/commit/1aaf26b2d3f4bb19d5dbcbba8176f80cd3892a13))
* **webapp:** virtualize log dialog trace list ([4f34205](https://github.com/brandonocasey/rom-weaver/commit/4f3420583635310348982440bba78414c1c2aac9))
* **webapp:** warn on doubled output extension ([f1bea83](https://github.com/brandonocasey/rom-weaver/commit/f1bea83f8bd210593cac833eb8ad2c810eb394eb))


### Bug Fixes

* **app:** gate bundle entry outputChecks to chain-prefix selections ([567ed81](https://github.com/brandonocasey/rom-weaver/commit/567ed810f4548d3eb21bc5589c362350196b9702))
* **app:** verify no-evidence patches against base ([dd5668a](https://github.com/brandonocasey/rom-weaver/commit/dd5668a0aee7e7a15f819d77a03b33b62b99be2e))
* **browser:** stabilize workflow staging ([eba0510](https://github.com/brandonocasey/rom-weaver/commit/eba0510cb2874f10ddac67079a34f8d2ef8370ed))
* **bundle:** host schema $id on github pages ([e5be829](https://github.com/brandonocasey/rom-weaver/commit/e5be829b90a3ae91f97674f57825eb373ee892a6))
* **bundle:** point schema $id at rom-weaver.com ([4ada54f](https://github.com/brandonocasey/rom-weaver/commit/4ada54f39b3b3a9dd0abaeefc24719d7cf02f3eb))
* **cargo:** make workspace crates publishable ([#24](https://github.com/brandonocasey/rom-weaver/issues/24)) ([1b87942](https://github.com/brandonocasey/rom-weaver/commit/1b87942e00734c0caba0f5b6da79984f59682b27))
* **cargo:** restore xdvdfs dev-dependencies dropped by publish metadata ([8d75a39](https://github.com/brandonocasey/rom-weaver/commit/8d75a39892d2e392576a84d14e3a9338daae10a5))
* **chd:** bound split checksum workers ([2e95883](https://github.com/brandonocasey/rom-weaver/commit/2e9588368f8985bf5909c89b1b85454c88703711))
* **checksum:** corroborate snes copier header detection ([5a12cbe](https://github.com/brandonocasey/rom-weaver/commit/5a12cbe7daa76bb1ea2a4a4b5b495bc15c8a4bee))
* **ci:** drop --offline from third-party license metadata ([535299b](https://github.com/brandonocasey/rom-weaver/commit/535299bd0bff24197574506a729c300f6e7212c0))
* **ci:** let the Rust gate cancel with the run instead of failing ([#60](https://github.com/brandonocasey/rom-weaver/issues/60)) ([437353b](https://github.com/brandonocasey/rom-weaver/commit/437353b61dbe9dd3fa1e9f5feff46a4bc14e62f4))
* **ci:** match cloudflare already-exists error code 8000002 ([a990607](https://github.com/brandonocasey/rom-weaver/commit/a990607822db4ac395773590a6f18d63158b5e3a))
* **ci:** repair the pipeline from toolchain provisioning through e2e ([#13](https://github.com/brandonocasey/rom-weaver/issues/13)) ([670adab](https://github.com/brandonocasey/rom-weaver/commit/670adabbe297fe97050d8b1282df12b4f7dfcf26))
* **ci:** resolve Windows CLI binaries ([354adc7](https://github.com/brandonocasey/rom-weaver/commit/354adc776be41c57883edba2fe5ef10002a0b29d))
* **ci:** unbreak npm ci and the release workflow's pre-checkout gh calls ([#31](https://github.com/brandonocasey/rom-weaver/issues/31)) ([e945c2a](https://github.com/brandonocasey/rom-weaver/commit/e945c2abcb5822f4149720cf617b5e53560d4beb))
* **ci:** use cross-spawn for npm publishing ([cfc1e9b](https://github.com/brandonocasey/rom-weaver/commit/cfc1e9b3d6a0773ff62a6551ddf0236b022ed87d))
* **ci:** use npm.cmd on Windows ([0edab6a](https://github.com/brandonocasey/rom-weaver/commit/0edab6ab1fce39f2c3c59ffbba1906386e078c03))
* **cli:** align smoke and man packaging ([4a1ab01](https://github.com/brandonocasey/rom-weaver/commit/4a1ab0169dca3aea826063e9ada45cbdfebe5726))
* **cli:** migrate remaining wasm payloads, scripts, and expect/assume edges ([4ad7de3](https://github.com/brandonocasey/rom-weaver/commit/4ad7de386a480fc7a50493d83d08a85bf1e5ba19))
* **cli:** reject patch output aliases ([d4cf798](https://github.com/brandonocasey/rom-weaver/commit/d4cf798b6e1d71dc2750cd675af180b7b5e8357d))
* **cli:** silence bundle context warning ([7b53012](https://github.com/brandonocasey/rom-weaver/commit/7b53012a95ffdda842668f0077ad35a34aaf8cc5))
* **cli:** update user-facing strings that named removed flags ([5a9e7e2](https://github.com/brandonocasey/rom-weaver/commit/5a9e7e2bf165fac677934c5dd277093b82111375))
* **config:** exclude vendored rust from fmt gate ([9f38de5](https://github.com/brandonocasey/rom-weaver/commit/9f38de516089297565e78a52af0f02845240fec8))
* **containers:** make extraction transactional ([abf0c6e](https://github.com/brandonocasey/rom-weaver/commit/abf0c6e10c6bd0542935337f512031d654c88ef8))
* **core:** report compression worker panics ([ba2d92d](https://github.com/brandonocasey/rom-weaver/commit/ba2d92d2aab783b2a432735467f19b8daf125238))
* **deps:** restore vendor submodule gitlinks ([6c737be](https://github.com/brandonocasey/rom-weaver/commit/6c737be0f3efe28be79086b9c3f62e8d9d3364f4))
* **docker:** let the CLI image run as any --user ([7d01bec](https://github.com/brandonocasey/rom-weaver/commit/7d01beccef74ae0cf6ca790755fe4b0a9340d4a2))
* **docker:** make the build caches actually cache ([#46](https://github.com/brandonocasey/rom-weaver/issues/46)) ([c0f913b](https://github.com/brandonocasey/rom-weaver/commit/c0f913b129bed0c3be8140d4c3e5b6c69c893795))
* **docker:** set pipefail for piped builder RUNs ([e42bc80](https://github.com/brandonocasey/rom-weaver/commit/e42bc80b1d8e17b51093720956eb7aa051bbef6a))
* **docs:** stop doctoc rewriting non-markdown files ([e3f09b2](https://github.com/brandonocasey/rom-weaver/commit/e3f09b2cf2d12f40c2b337ba923a87280d4ab0be))
* **e2e:** pass inputs with explicit flags ([5c58a6c](https://github.com/brandonocasey/rom-weaver/commit/5c58a6cf1ccee2f8ecb492520f2392a549ff6f4c))
* **gdrom:** harden ISO writer layout ([e4b34cd](https://github.com/brandonocasey/rom-weaver/commit/e4b34cd5843b434fc9efd5c4c38c5ec4211a7572))
* **libarchive:** relay 7z LZMA2 MT progress while a drain waits on a worker ([#61](https://github.com/brandonocasey/rom-weaver/issues/61)) ([2dd0011](https://github.com/brandonocasey/rom-weaver/commit/2dd0011c6f157fb4805f1b85e036dd85e801e8a0))
* **metadata:** normalize author name ([2464b90](https://github.com/brandonocasey/rom-weaver/commit/2464b905a72a68c4a3ff556da1e670c54e54cc8f))
* **nod:** resync vendored fork with upstream, dropping read-on-main ([3b982cf](https://github.com/brandonocasey/rom-weaver/commit/3b982cfbcc0af1148a2b6ef054307a84af9465d4))
* **prototype:** refine narrow layout ([73e3605](https://github.com/brandonocasey/rom-weaver/commit/73e360536cd4955de3fa4f0f3e86688dc25ef9de))
* **pwa:** serialize COEP mode hydration ([2d25aeb](https://github.com/brandonocasey/rom-weaver/commit/2d25aebd81ea60d469977a6bb6b5a7c7a864e238))
* **react:** anchor update banner to measured dock height ([440839a](https://github.com/brandonocasey/rom-weaver/commit/440839a2ee26f58fc458546b73082a26188dbe79))
* **react:** avoid dead iOS save fallback ([aac1aea](https://github.com/brandonocasey/rom-weaver/commit/aac1aea1984dab3fad75db3b1cb944b05283c774))
* **react:** clarify empty workflow motion ([53ba085](https://github.com/brandonocasey/rom-weaver/commit/53ba08501d21535b68de97217510d4a2051039f4))
* **react:** clarify output header mode ([c52cb5d](https://github.com/brandonocasey/rom-weaver/commit/c52cb5d7de3da274117c4903f0a6a541e86c0509))
* **react:** cluster mobile masthead tools, 44px touch targets ([a814786](https://github.com/brandonocasey/rom-weaver/commit/a81478602ae3b1d29f4e95ee1ae163fc6c3de4a0))
* **react:** commit pointer reorders reliably ([c711442](https://github.com/brandonocasey/rom-weaver/commit/c7114429786fe3c1f00584bae55b0e75d020de83))
* **react:** drop empty patch options drawers outside bundle-edit mode ([cebc6a4](https://github.com/brandonocasey/rom-weaver/commit/cebc6a43b0324f394f5dcd56a8f5e00b98d4077e))
* **react:** fall back to a generic drop-input label ([fac1399](https://github.com/brandonocasey/rom-weaver/commit/fac13992d0022102b0a54e2dbbe80cec063027d1))
* **react:** fit label and hash on one line at 300px ([bca426c](https://github.com/brandonocasey/rom-weaver/commit/bca426cb3b07e9b4160ed7f9e9b9efd3211cd6fd))
* **react:** flatten hero drop-zone crossfade on tab switch ([b2f4785](https://github.com/brandonocasey/rom-weaver/commit/b2f4785b68aa0e77826caeca5b1346a65b56ed82))
* **react:** gate nested chd split ([67db530](https://github.com/brandonocasey/rom-weaver/commit/67db530ba006c8d931658da41c91ef5dad34f1c5))
* **react:** harden runner lifecycle ([e66bddc](https://github.com/brandonocasey/rom-weaver/commit/e66bddc78c03fd8a9a5a6792fa1ad6fdaf21539f))
* **react:** header pin on the meta line, themed check add/remove, edits re-verify ([4dd65fc](https://github.com/brandonocasey/rom-weaver/commit/4dd65fcab94cf0645118f2f01fd9a674f05e0c91))
* **react:** hide internal operations scratch dir from surfaced paths ([b6621b8](https://github.com/brandonocasey/rom-weaver/commit/b6621b8a579727aba89497757c360f29020ac2f1))
* **react:** hold long hashes to one line ([c0578f8](https://github.com/brandonocasey/rom-weaver/commit/c0578f8ea5fc7d14a230257aa908ff9cbca8ef52))
* **react:** inset checks chip and hint from frame ([163d786](https://github.com/brandonocasey/rom-weaver/commit/163d786eb936626dd8c504f10685221303ce2f02))
* **react:** integrate tools input hero ([473ccc6](https://github.com/brandonocasey/rom-weaver/commit/473ccc67e3da03d0a921699c81c0904eae6b0ee5))
* **react:** isolate ios wasm workers ([46538f4](https://github.com/brandonocasey/rom-weaver/commit/46538f41eb4da37e22ed84e031e3491f414daf32))
* **react:** isolate runtime output lifetimes ([3b8faae](https://github.com/brandonocasey/rom-weaver/commit/3b8faaed3556aeaf98bf4cb1f98fd38c94b413b0))
* **react:** keep help popovers visible ([3293019](https://github.com/brandonocasey/rom-weaver/commit/329301905af585f045edcd8d548d9bb26766ffba))
* **react:** keep mobile update toast in flow ([652ed93](https://github.com/brandonocasey/rom-weaver/commit/652ed93d4eee72fabb732dcb2e37b0f605232fc5))
* **react:** keep staged patch names visible ([4edde8f](https://github.com/brandonocasey/rom-weaver/commit/4edde8fd7dda169b2340fb7288f5bd5b8ac53858))
* **react:** label bundle action format ([961c9db](https://github.com/brandonocasey/rom-weaver/commit/961c9db1a81256ef5bf6ecfefbcb90835cf48a88))
* **react:** ladder down configured shared-memory max ([78477c1](https://github.com/brandonocasey/rom-weaver/commit/78477c18c3c36fd6f6f88a3cf7e28707858db0b7))
* **react:** limit quota error context ([25acbc0](https://github.com/brandonocasey/rom-weaver/commit/25acbc032af3d979a32956b3caf90bb73050ee4a))
* **react:** match paired BYTES check seam to row edges ([6dd6904](https://github.com/brandonocasey/rom-weaver/commit/6dd690436e028f601fd675998b66bfe2e7c2e995))
* **react:** meet WCAG 2.2 target-size + contrast in patch UI ([366ced3](https://github.com/brandonocasey/rom-weaver/commit/366ced3b8a8e1e8167504bd5d6ac16c89eb0fb89))
* **react:** move mobile nav to masthead ([cf21be1](https://github.com/brandonocasey/rom-weaver/commit/cf21be1b6979e6267786b6998505b9d4d07b7f7e))
* **react:** move Select all toolbar to bottom of patch-select modal ([07c52f3](https://github.com/brandonocasey/rom-weaver/commit/07c52f3f9055c27f72319ac7f1d140892448f367))
* **react:** own OPFS-backed source lifetimes ([51ad4f5](https://github.com/brandonocasey/rom-weaver/commit/51ad4f55a76851f8884e262833cc54d164ed2959))
* **react:** pair short expected-rom check rows like the resolved card ([bfa7f40](https://github.com/brandonocasey/rom-weaver/commit/bfa7f4099520add533c51f348a2096274de2f6a2))
* **react:** polish pinned output step and output-name alignment ([a7d3267](https://github.com/brandonocasey/rom-weaver/commit/a7d326752b9201ec1d469a021432a27ddca98535))
* **react:** preserve staged source identity ([7861299](https://github.com/brandonocasey/rom-weaver/commit/7861299a2a4b3e6029fabdc55d3f33a95cc8737a))
* **react:** prevent mobile footer overflow ([bcc74f7](https://github.com/brandonocasey/rom-weaver/commit/bcc74f7dfba05170c90efe70644988ef2292ba75))
* **react:** reconcile strict lint rebase ([367ae8b](https://github.com/brandonocasey/rom-weaver/commit/367ae8ba6de1ce99708862fc1550f06d4bb2c2d2))
* **react:** recover dropped files without directory entries ([e4613d8](https://github.com/brandonocasey/rom-weaver/commit/e4613d85c09a9a1485e9ed35b9158a3a4ba46840))
* **react:** rename output for enabled patches ([467f96e](https://github.com/brandonocasey/rom-weaver/commit/467f96e9a39c6a6adb06a6683d75f34f4063e2ec))
* **react:** report active extraction time ([99d5400](https://github.com/brandonocasey/rom-weaver/commit/99d5400ef31fe18e96f7aa7106803082983e7c76))
* **react:** satisfy biome defaults ([73c916b](https://github.com/brandonocasey/rom-weaver/commit/73c916b7f6eea0575012193441cbec912ad0e2c9))
* **react:** satisfy strict lint checks ([b0fb057](https://github.com/brandonocasey/rom-weaver/commit/b0fb05736c8f3dd54d76653013796207b6aa6fcc))
* **react:** serialize apply drop routing ([1f4f008](https://github.com/brandonocasey/rom-weaver/commit/1f4f008970ea9e3959e2e8d13fe9bdce2711bf73))
* **react:** share the url hash between the tab router and bundle-edit mode ([881462e](https://github.com/brandonocasey/rom-weaver/commit/881462e9b52e1b34c5f00c80020b012311926d71))
* **react:** sharpen weave hero copy to decompressed-rom + download framing ([0c5df9e](https://github.com/brandonocasey/rom-weaver/commit/0c5df9e547a553f78fa2fca52866e1622b302b17))
* **react:** shorten build version display ([baac954](https://github.com/brandonocasey/rom-weaver/commit/baac954c707ccaba15858e290128fbd1813d0b85))
* **react:** show extract chain for bundle inputs ([29297e8](https://github.com/brandonocasey/rom-weaver/commit/29297e874c2872a090802fdbd3fbff9cb021af77))
* **react:** stabilize browser input staging ([089c81c](https://github.com/brandonocasey/rom-weaver/commit/089c81ce711bba20792769dacce05ae10af7992d))
* **react:** stop ios lag and view-transition flicker ([5b5b6fb](https://github.com/brandonocasey/rom-weaver/commit/5b5b6fbb2c2342b5c8899d6d69c042c03989293a))
* **react:** stop wiping shared OPFS storage ([2dcad83](https://github.com/brandonocasey/rom-weaver/commit/2dcad8380475765b34de6e4d2729595a6fb15bd5))
* **react:** strip operations scratch dir from patch selection breadcrumbs ([d0f024e](https://github.com/brandonocasey/rom-weaver/commit/d0f024e49bb903b3dd50da3c55ba073dc5713aab))
* **react:** unify check-value sizing, hold one line at 300px ([62afeff](https://github.com/brandonocasey/rom-weaver/commit/62afeff800e2ea7f9d6693e68709fd9cc990dbda))
* **react:** unify form control text size on ios ([a78e69e](https://github.com/brandonocasey/rom-weaver/commit/a78e69e72c86823ca4b3cc44cd2ed804140ce3db))
* **react:** update project links ([1b0c597](https://github.com/brandonocasey/rom-weaver/commit/1b0c5978876e3a25f4568d2a6f934efbb27abea2))
* **react:** use server.ws for vite hmr options ([3a4d11b](https://github.com/brandonocasey/rom-weaver/commit/3a4d11b6f99e294848a59169fe663b83c1f2f8a5))
* **react:** widen single patch card ([34233f0](https://github.com/brandonocasey/rom-weaver/commit/34233f03cbf396320232188b143ed358d2594dad))
* **release:** aggregate prerelease changelogs ([#22](https://github.com/brandonocasey/rom-weaver/issues/22)) ([421618f](https://github.com/brandonocasey/rom-weaver/commit/421618f8df984ce87baf8f3d46c47a0bf1947821))
* **release:** download draft checksums ([c8202a1](https://github.com/brandonocasey/rom-weaver/commit/c8202a1853b2ba5fc3f37f2164e0fac19897217e))
* **release:** keep prereleases off latest for npm and docker ([651c1ac](https://github.com/brandonocasey/rom-weaver/commit/651c1ac78c066a4f9607eef7891dcd6dc073a35d))
* **release:** keep webapp archives raw ([#73](https://github.com/brandonocasey/rom-weaver/issues/73)) ([c1f62b8](https://github.com/brandonocasey/rom-weaver/commit/c1f62b8064add58ce5af93c348836c47d3c65ead))
* **release:** name the prerelease channel beta everywhere ([401c105](https://github.com/brandonocasey/rom-weaver/commit/401c105312c80b75180cc7b3f51952cb5ac951e3))
* resolve open CodeQL security alerts ([#29](https://github.com/brandonocasey/rom-weaver/issues/29)) ([43f49fd](https://github.com/brandonocasey/rom-weaver/commit/43f49fde351149c8f201f426754717c2152dadbf))
* **rust:** remove lint suppression debt ([6064640](https://github.com/brandonocasey/rom-weaver/commit/6064640cc3e216bca51a28323b3c6de5ba62d733))
* **vendor:** repair vendored test targets exposed by workspace membership ([12c6b91](https://github.com/brandonocasey/rom-weaver/commit/12c6b91f1d06f4582b8cc22c5f5bba9d64046ec3))
* **wasm:** add multi-select host import ([c624824](https://github.com/brandonocasey/rom-weaver/commit/c6248245b4d3a065c5ec17f7215efdefaba7a1c9))
* **webapp:** align log header controls ([6e5ae23](https://github.com/brandonocasey/rom-weaver/commit/6e5ae2350be5e9d7f2bd17edc2d99647227d93ac))
* **webapp:** cancel pending-drop timers on unmount ([#49](https://github.com/brandonocasey/rom-weaver/issues/49)) ([aba587d](https://github.com/brandonocasey/rom-weaver/commit/aba587d0e1541d8da5722740ecfa4d37748a31fa))
* **webapp:** compress the generated service worker ([abfb014](https://github.com/brandonocasey/rom-weaver/commit/abfb0149084d68d565201509b8471e864236065d))
* **webapp:** derive nested thread worker URL from the worker's own script ([#30](https://github.com/brandonocasey/rom-weaver/issues/30)) ([e04e8fd](https://github.com/brandonocasey/rom-weaver/commit/e04e8fd2e6ebc1e2d9c1dea36b73c7a22bbe1d55))
* **webapp:** drop CNAME from the static asset copy list ([3e0ab2e](https://github.com/brandonocasey/rom-weaver/commit/3e0ab2e75bd92022998f8d42f542b949bccc0d60))
* **webapp:** emit gzip siblings alongside brotli ([5fd2e07](https://github.com/brandonocasey/rom-weaver/commit/5fd2e07db1e33800614429de6193c9e6e3e716b9))
* **webapp:** group discs during staging ([c583163](https://github.com/brandonocasey/rom-weaver/commit/c583163a89d7a051984e43052ecd0edc3289d6f5))
* **webapp:** keep chained patch verdicts through readiness ([0825c43](https://github.com/brandonocasey/rom-weaver/commit/0825c43e835bba48b272e2781238a19560be997f))
* **webapp:** keep log actions right aligned ([5b80433](https://github.com/brandonocasey/rom-weaver/commit/5b80433ea55d64316c4e038f5dad67628f30e552))
* **webapp:** keep progress cancel off the bar on phones ([334e703](https://github.com/brandonocasey/rom-weaver/commit/334e7033d532c8253b8fa9df16a66ca206f7c891))
* **webapp:** move disc checksum timing ([3a957ad](https://github.com/brandonocasey/rom-weaver/commit/3a957adf6fe5d19952513ba8ec2cff793b988da4))
* **webapp:** patch brace-expansion DoS advisories ([e7be870](https://github.com/brandonocasey/rom-weaver/commit/e7be87020f941bf6379502b0d2ddb2879517bf9d))
* **webapp:** preserve patchless output extension ([82ddaf9](https://github.com/brandonocasey/rom-weaver/commit/82ddaf92fbb769a8c506b7356257b8a792224e74))
* **webapp:** preserve staging fallbacks ([37c7847](https://github.com/brandonocasey/rom-weaver/commit/37c7847b7fd7abccfd1b114c0fd7afe8436dd3ae))
* **webapp:** prevent duplicate validation ([c2d4326](https://github.com/brandonocasey/rom-weaver/commit/c2d43264cf857a7508d90591fe96100546b8e875))
* **webapp:** regenerate first-weave sample at bundle v1 ([f7948b0](https://github.com/brandonocasey/rom-weaver/commit/f7948b009bacb08d71bac841db5138e6b82d5549))
* **webapp:** restore Create tab label ([1219dbe](https://github.com/brandonocasey/rom-weaver/commit/1219dbe39a73298e423cbc7b44c6817881824985))
* **webapp:** retire stale download when new files are dropped ([bc83d2f](https://github.com/brandonocasey/rom-weaver/commit/bc83d2fe63ce13051140398587793e4ea92e1eb7))
* **webapp:** retry OPFS removal while a handle is closing ([59644dc](https://github.com/brandonocasey/rom-weaver/commit/59644dc2d657fc6c290845866ebfb2cd453d9060))
* **webapp:** settle bundle verification ([fa57fa9](https://github.com/brandonocasey/rom-weaver/commit/fa57fa98cdda27c1bb8ac46be270039f78bb167c))
* **webapp:** show extracted files in drawer ([5b41a02](https://github.com/brandonocasey/rom-weaver/commit/5b41a0289724554903e22f31f16a115e8a3b551d))
* **webapp:** stack create sources and seat the swap hinge ([b5788ca](https://github.com/brandonocasey/rom-weaver/commit/b5788cad01d2d054873ee188afb08ee69a7049df))
* **webapp:** trace page-wide file drops ([8c68498](https://github.com/brandonocasey/rom-weaver/commit/8c68498a8450f393457121fa7a46e72b0ed15370))


### Performance Improvements

* **app:** batch independent patch validation into one wasm call ([c5a7063](https://github.com/brandonocasey/rom-weaver/commit/c5a7063a354a5876aa774cc34832ea1dd2ad46c1))
* **app:** skip container probe cascade for identified patch entries ([da5bd83](https://github.com/brandonocasey/rom-weaver/commit/da5bd8333f0fc65fa4c3f9cb280ee012de5a4c4c))
* **ci:** cache nightly wasm artifact ([3d8c290](https://github.com/brandonocasey/rom-weaver/commit/3d8c2900a632608bfb334fccddedaecacc682300))
* **ci:** shorten required workflow path ([7512274](https://github.com/brandonocasey/rom-weaver/commit/7512274f7805089d23610b960a3b12b608854854))
* **ci:** split macOS and webapp jobs off the critical path ([#62](https://github.com/brandonocasey/rom-weaver/issues/62)) ([ff4fa53](https://github.com/brandonocasey/rom-weaver/commit/ff4fa5338922a4924156623dacb920fd65d13a31))
* **core:** cache shared file blocks ([734df40](https://github.com/brandonocasey/rom-weaver/commit/734df40a1406f942aece88f006e56151b59e3054))
* **react:** defer mobile runner eviction until work drains ([d60f4ac](https://github.com/brandonocasey/rom-weaver/commit/d60f4ac2b2b05afc8bffce9686e8e05996e125c0))
* **react:** release idle warmup runner ([d143018](https://github.com/brandonocasey/rom-weaver/commit/d1430186d070fd25ab2e91bb12c6b0b4a5a169b5))
* **react:** reuse warm wasm runner for light ops on apple mobile ([98f6dc8](https://github.com/brandonocasey/rom-weaver/commit/98f6dc8b0b0bb1314693499bf31007731ea154a2))
* **react:** skip deep validation for disabled patches ([48f8607](https://github.com/brandonocasey/rom-weaver/commit/48f86070c59b7219f2e4a5c1d1e14a8e8ad6db1a))
* **release:** reuse native build artifacts ([c5e5836](https://github.com/brandonocasey/rom-weaver/commit/c5e58367dcb0c0f6865f00d1a8d0958dd24c6d40))
* **release:** reuse tested wasm artifact ([524ec78](https://github.com/brandonocasey/rom-weaver/commit/524ec78209425711a821674e56af32f2c259882a))
* **webapp:** re-stage only the swapped patch on replace ([1b8f550](https://github.com/brandonocasey/rom-weaver/commit/1b8f5502151315c1aa5599d6de4e215c5cab5641))
* **webapp:** reduce first-drop latency ([a36b5b3](https://github.com/brandonocasey/rom-weaver/commit/a36b5b383512622efd5e15c769834053aa4264a1))


### Reverts

* **ci:** drop the Windows Rust toolchain cache ([#56](https://github.com/brandonocasey/rom-weaver/issues/56)) ([#58](https://github.com/brandonocasey/rom-weaver/issues/58)) ([9cc557a](https://github.com/brandonocasey/rom-weaver/commit/9cc557a49036cd3c72d5f475ed788e880012be94))
* **nod:** remove split codec gates ([2490c37](https://github.com/brandonocasey/rom-weaver/commit/2490c3721b781bf1c9ebfc38d47a7863ee14b388))
* **react:** drop pinned mobile output step ([ffa5371](https://github.com/brandonocasey/rom-weaver/commit/ffa53717eeaa4e3092c0c14fa54763ee21267a5d))


### Documentation

* **readme:** mark 0.6.3 first public release ([58a3351](https://github.com/brandonocasey/rom-weaver/commit/58a3351d4824ef3b81afddc45a9c2e7f192158e3))
* **readme:** mark 0.6.4 first public release ([09c29a5](https://github.com/brandonocasey/rom-weaver/commit/09c29a5ddabb13ff590edfd6ad379b8588d9fa55))


### Code Refactoring

* **cli:** unify arg structs, filter enum, expect/assume tokens ([f2ccf9e](https://github.com/brandonocasey/rom-weaver/commit/f2ccf9e55472715f593f1fe6e6b66b1c588dedbc))
* **webapp:** rename workerThreads to threads ([443604f](https://github.com/brandonocasey/rom-weaver/commit/443604fe8f1cb98a3ac68c154955464e089c42e4))


### Continuous Integration

* **release:** build releases as drafts so immutability works ([#44](https://github.com/brandonocasey/rom-weaver/issues/44)) ([30478f6](https://github.com/brandonocasey/rom-weaver/commit/30478f60e397c703f560514f4f4e0a70f04a3f76))

## [0.6.4](https://github.com/brandonocasey/rom-weaver/compare/v0.6.4...v0.6.4) (2026-07-22)


### ⚠ BREAKING CHANGES

* **bundle:** reset bundle format to v1
* **cli:** unify arg structs, filter enum, expect/assume tokens
* **webapp:** the React form components' workerThreads prop is now threads.
* rename manifests to bundles

### Features

* **app:** basis-aware chain verification at apply time ([c50fc06](https://github.com/brandonocasey/rom-weaver/commit/c50fc06de47821cee388080a522b3de9c972c1fb))
* **app:** detect bundles by content not filename ([fda5e2f](https://github.com/brandonocasey/rom-weaver/commit/fda5e2f4f728ceea4df1db1098f0490cc4194e35))
* **app:** per-patch basis field in the bundle schema (v2) ([18ac390](https://github.com/brandonocasey/rom-weaver/commit/18ac390b444d91242808af44c2473d41160c7a68))
* **app:** verification planner + patch-validate --plan ([c53d073](https://github.com/brandonocasey/rom-weaver/commit/c53d073ca02f8111d5d925ddbe32df4b4abae8f0))
* **bundle:** preserve metadata on replacement ([a69cf5e](https://github.com/brandonocasey/rom-weaver/commit/a69cf5e97676568e859a862b82c24fafb2ca072f))
* **bundle:** reset bundle format to v1 ([91abe6f](https://github.com/brandonocasey/rom-weaver/commit/91abe6fcca8e424dbc833abcabece54bae19c6f9))
* **cargo:** publish workspace crates ([92135f9](https://github.com/brandonocasey/rom-weaver/commit/92135f9a9da456038eb026e591fe3b042b8a1018))
* **ci:** add pull request preview deployments ([5386f6f](https://github.com/brandonocasey/rom-weaver/commit/5386f6fdf16163de06e48542b051a7e675bcf63f))
* **ci:** cascade webapp deploys down the channel ladder ([521e696](https://github.com/brandonocasey/rom-weaver/commit/521e6960d272efb89bc8d4dbc967885af115e67b))
* **cli:** accept '-' stdin input for checksum and probe ([aedb4cc](https://github.com/brandonocasey/rom-weaver/commit/aedb4ccd78ebafb6053651b085e314d62e44a013))
* **cli:** add --color/--no-color, completions, unify entry ([b88bfba](https://github.com/brandonocasey/rom-weaver/commit/b88bfba5298f3e53e352887b516b3bf3c3f5f583))
* **cli:** add configurable log levels ([13a7775](https://github.com/brandonocasey/rom-weaver/commit/13a77754bfb02fbb621752bfaa1aac2ae3e06950))
* **cli:** add dependency trace flag ([a98891f](https://github.com/brandonocasey/rom-weaver/commit/a98891ffa5f0d32943267c8cb42bc5a94fdc8d50))
* **cli:** add prebuilt install methods ([23a2197](https://github.com/brandonocasey/rom-weaver/commit/23a2197ed6b848d85e1bfec3cf3cda96fcf62c17))
* **cli:** add weave alias for patch apply ([4653c0e](https://github.com/brandonocasey/rom-weaver/commit/4653c0e02102b94830bade3ec515b1529d12d9d4))
* **cli:** preflight input and output access ([f757fd9](https://github.com/brandonocasey/rom-weaver/commit/f757fd9bbd8780f1353af1b4232b4f35ecb3ea96))
* **cli:** publish native npm packages ([18544a2](https://github.com/brandonocasey/rom-weaver/commit/18544a27b36306b21a74711c4ab5f40c1d30e204))
* **cli:** unify bundle with apply + schema authoring ([6c088a0](https://github.com/brandonocasey/rom-weaver/commit/6c088a06e64c3a0f5aca53bc4e2dca91292c8339))
* **core:** granular patch check scopes ([636c796](https://github.com/brandonocasey/rom-weaver/commit/636c796e6f9828d2b68c1e92f58c1baa9aa9ba7a))
* **core:** name the path an i/o failure blames ([f442b29](https://github.com/brandonocasey/rom-weaver/commit/f442b29708d9271d4997bb29e7d2c49e4a875317))
* **docker:** publish major series tag from 1.0.0 on ([1bed0f0](https://github.com/brandonocasey/rom-weaver/commit/1bed0f02a7323f335ef9152338b4c5a499f4b309))
* **manifest:** reuse staged export sources ([4836b8d](https://github.com/brandonocasey/rom-weaver/commit/4836b8d08b8ab717c6c7a5c9ed35461d24c4bfa4))
* **patch:** add editable patch version/author metadata ([a3598e2](https://github.com/brandonocasey/rom-weaver/commit/a3598e23286d093801adb3b34bb47a6e67172c49))
* **patch:** add format-aware preflight ([57c56ba](https://github.com/brandonocasey/rom-weaver/commit/57c56ba5e31b8863e30f4369da4ecb19352d0322))
* **patches:** add typed Solid metadata ([a6bfa29](https://github.com/brandonocasey/rom-weaver/commit/a6bfa29b5c20d23a8acadf2ad33b1440c9e23d97))
* **patches:** auto-detect N64 byte order ([0dc3afd](https://github.com/brandonocasey/rom-weaver/commit/0dc3afdbf735a4926513c1e898d9de9084e78a37))
* **patches:** report normalized whole-file endpoint metadata ([ce4bf9f](https://github.com/brandonocasey/rom-weaver/commit/ce4bf9fc5a0f3a7a4306d758213e7a8e7e7ca4bc))
* **prototype:** add ROM edge cases ([f70e9dc](https://github.com/brandonocasey/rom-weaver/commit/f70e9dcb6fb9ed03d518e4a84fb1ad13d49a5896))
* **prototype:** explore patch layout ([f883ddf](https://github.com/brandonocasey/rom-weaver/commit/f883ddfef47838355a62d242e847afa649e34bfe))
* **react:** add guarded page reset ([889c217](https://github.com/brandonocasey/rom-weaver/commit/889c21741c43bf6067038e90ebeac39e4d0d7337))
* **react:** add host OPFS ingest ([1576031](https://github.com/brandonocasey/rom-weaver/commit/1576031c42fba1ef0747f87b09f9349657fc9281))
* **react:** add license attribution to settings dialog ([c028a0b](https://github.com/brandonocasey/rom-weaver/commit/c028a0b6454b213bc4ee59cfba0f651a4c6efccf))
* **react:** add mobile-forward webapp ([f75cbc6](https://github.com/brandonocasey/rom-weaver/commit/f75cbc6b3ca3d649dc91428a51a6d3baa864b6e0))
* **react:** animate input identification ([b52a3b4](https://github.com/brandonocasey/rom-weaver/commit/b52a3b499f76ef7fdea181f84bab055268bb99de))
* **react:** author basis select + basis frozen into bundle exports ([d910b63](https://github.com/brandonocasey/rom-weaver/commit/d910b63195deb48833d8cb955cd5eb65c3240a62))
* **react:** bundle-edit mode gates authoring behind an explicit editor ([78dbf07](https://github.com/brandonocasey/rom-weaver/commit/78dbf07c3c0751c0ef879bbb5f3105c05b7b3b47))
* **react:** bytes field in patch verification and slotted expected-rom look ([c13a95c](https://github.com/brandonocasey/rom-weaver/commit/c13a95c9241b872349dae7765acefe8ffc80c8db))
* **react:** chain verdict chips + one-click order fix ([eb5e0e0](https://github.com/brandonocasey/rom-weaver/commit/eb5e0e08d7f3c7413037221d6c82428985aaeb85))
* **react:** content-probe non-canonical bundle json on drop ([19c3b79](https://github.com/brandonocasey/rom-weaver/commit/19c3b7913580881d8af1389137c7e5845e2d8849))
* **react:** edit patch name and description inline on the card in bundle-edit mode ([e3983e8](https://github.com/brandonocasey/rom-weaver/commit/e3983e8325f4c09463efff0d1907342130e58b73))
* **react:** empty-state landing hero ([e78d66a](https://github.com/brandonocasey/rom-weaver/commit/e78d66a80de792c3e0e38c7cbcd435de51b5dbff))
* **react:** fell-line drop-zone hero ([0099b8b](https://github.com/brandonocasey/rom-weaver/commit/0099b8bf3bc87613e84362b34f4b5170dc5149cd))
* **react:** fluid rhythm tokens across viewports ([8292eba](https://github.com/brandonocasey/rom-weaver/commit/8292eba841251a9cc7010191018172d9f8a6b8b5))
* **react:** format-aware bundle export action label ([a8ec95a](https://github.com/brandonocasey/rom-weaver/commit/a8ec95a6ae9fc588d5ee6727bac59d41a6202432))
* **react:** gate beta workflow navigation ([d9a181a](https://github.com/brandonocasey/rom-weaver/commit/d9a181a866427920fe483e221fa230a0f31ae70e))
* **react:** improve patch reorder controls ([017affa](https://github.com/brandonocasey/rom-weaver/commit/017affa71006314052a5e566ebba6af8410a8cd4))
* **react:** label apply timing and manifest export progress ([bbe8adc](https://github.com/brandonocasey/rom-weaver/commit/bbe8adc684ecaf39f37fc3dc207709710fc02eff))
* **react:** localize chain verification chrome + disc-track actuals fix ([3a92e34](https://github.com/brandonocasey/rom-weaver/commit/3a92e3461e1a62f10d7bda5c28b17e824ec99256))
* **react:** log startup config ([aca0ac5](https://github.com/brandonocasey/rom-weaver/commit/aca0ac55aa4d3a94909f47be81333094ec118392))
* **react:** make manifest export opt-in ([9b3fa3a](https://github.com/brandonocasey/rom-weaver/commit/9b3fa3a4b5dd5e98d84981ea77a13237758ff435))
* **react:** make manifest exports re-downloadable ([0ca013f](https://github.com/brandonocasey/rom-weaver/commit/0ca013fd6525a8769b2a475a89119a509f495799))
* **react:** mark rom rows from the chain-input patch's own checks ([a440db1](https://github.com/brandonocasey/rom-weaver/commit/a440db1914d2bb73b2d211af3461a5aca69b8346))
* **react:** masthead tool labels on wide screens ([637048d](https://github.com/brandonocasey/rom-weaver/commit/637048d32fb523f5e47b9a88b6a4af45f02a8cb3))
* **react:** morph hero into add-row on bench fill ([dfbcf33](https://github.com/brandonocasey/rom-weaver/commit/dfbcf3314272e614f9aefc2e5de11f759ebcc713))
* **react:** move patch card actions into a three-dot menu ([241b069](https://github.com/brandonocasey/rom-weaver/commit/241b06929127a7855819d770eabda69415fd1daf))
* **react:** patch card name, description, and extract polish ([221a7a7](https://github.com/brandonocasey/rom-weaver/commit/221a7a71590c2c925cf64bde606f657a87cdf67a))
* **react:** pin output step and slim dock on mobile ([143ac41](https://github.com/brandonocasey/rom-weaver/commit/143ac412b9ce205a56dd17db87aa28541f0ef11d))
* **react:** plan-driven output verification line ([33fc898](https://github.com/brandonocasey/rom-weaver/commit/33fc89824091ed6764830be1b5937de03fffa979))
* **react:** plan-fed ROM Expected group + base-conflict notice ([e03b363](https://github.com/brandonocasey/rom-weaver/commit/e03b363771a3c8decc568e38d1142ac01b8273f7))
* **react:** plan-mode chain validation ([0ec8365](https://github.com/brandonocasey/rom-weaver/commit/0ec8365b27ea237e8d0ab00607353195ff94bca0))
* **react:** refine responsive apply workflow ([92fd5b3](https://github.com/brandonocasey/rom-weaver/commit/92fd5b3b8840870a3d6be9ff86fef6c136e08e45))
* **react:** remove report-issue button from log dialog ([2a6630d](https://github.com/brandonocasey/rom-weaver/commit/2a6630d1f49819fdd07ce311a53193aaf343b36e))
* **react:** rename apply workflow to weave ([bd22716](https://github.com/brandonocasey/rom-weaver/commit/bd22716bfa6c9a5cb486cd633d72c83c2a39d8af))
* **react:** rename the apply tab to weave with bundle-forward hero copy ([24aa367](https://github.com/brandonocasey/rom-weaver/commit/24aa36780dea3f2f204661410f869b4fc7f06d30))
* **react:** show bundle package as apply options readout ([e24b0a3](https://github.com/brandonocasey/rom-weaver/commit/e24b0a3094ad1cc7d4400313ffbf5b1ebf95b810))
* **react:** show bundle package dropdown in output options synced to settings ([0a5a25b](https://github.com/brandonocasey/rom-weaver/commit/0a5a25b5672cc97a8df60cf4c95badf242880351))
* **react:** show card-like ghost steps on desktop ([0f3aef9](https://github.com/brandonocasey/rom-weaver/commit/0f3aef9a748e9920c404b8f6b8b3f1726cff3ea7))
* **react:** streamline input hero ([68aa4be](https://github.com/brandonocasey/rom-weaver/commit/68aa4bea3850976d78381bcd9d1d1fa5bc1ec5e1))
* **react:** structured fault well for failed patch validation ([b91e3ce](https://github.com/brandonocasey/rom-weaver/commit/b91e3ce8f9286e5b43c3cc89662364e8febcc780))
* **react:** two-column wide-bench layout ([c3db8cb](https://github.com/brandonocasey/rom-weaver/commit/c3db8cb89c1e140512fc1a1ea7c8be71a67fa5f7))
* **react:** unify header chrome and drop footer ([108abbb](https://github.com/brandonocasey/rom-weaver/commit/108abbb1c8545bd729143e68c000a0ecdcfd19ee))
* **react:** unify patch checks into one editable drawer, drop bundle-author mode ([00fa1fa](https://github.com/brandonocasey/rom-weaver/commit/00fa1fa4b28dd688556c1a5913ccc9b3643b1bc9))
* **react:** unify patch meta control slot ([05dd16b](https://github.com/brandonocasey/rom-weaver/commit/05dd16bdc012af797d8a455989e679f603f4db50))
* **react:** verify entered patch checks against the ROM ([53699a8](https://github.com/brandonocasey/rom-weaver/commit/53699a8150bd50b00142cc51c9ff5479e3af1eab))
* rename manifests to bundles ([d77b897](https://github.com/brandonocasey/rom-weaver/commit/d77b8971097f3fe74c76689283db206157e5887e))
* **wasm:** forward configurable log levels ([8dc45c2](https://github.com/brandonocasey/rom-weaver/commit/8dc45c223b8718b6c73e4a58cf6238ff4a8c1c10))
* **wasm:** raise linear memory ceiling to 4gib ([2ada45c](https://github.com/brandonocasey/rom-weaver/commit/2ada45c51a9111275dcbbc6327dfe7ec71c51c5c))
* **webapp:** add create sample assets ([#63](https://github.com/brandonocasey/rom-weaver/issues/63)) ([5843528](https://github.com/brandonocasey/rom-weaver/commit/5843528b840ae0eeb136c45dd3a2213ab1726608))
* **webapp:** add first weave demo ([fdf0b2e](https://github.com/brandonocasey/rom-weaver/commit/fdf0b2e3aa72c461d72a11eba25c6df5cbc16ee5))
* **webapp:** adopt renamed CLI arg wire fields ([3a350b7](https://github.com/brandonocasey/rom-weaver/commit/3a350b77b4e18464d6c13f0d6dedd85df425c59e))
* **webapp:** channel identity + selectable accent themes ([b0b510e](https://github.com/brandonocasey/rom-weaver/commit/b0b510ef486aca5746959e6c9baaefb260509263))
* **webapp:** clarify patch preflight ([10f84eb](https://github.com/brandonocasey/rom-weaver/commit/10f84eb6fbcfacaace9671678e9fd1ffe16f5a2a))
* **webapp:** improve patch selection dialog ([394b180](https://github.com/brandonocasey/rom-weaver/commit/394b180887a0ce48144fac8b43db067e9cb09e5a))
* **webapp:** re-dye the logo per accent and per-channel app icons ([e704e68](https://github.com/brandonocasey/rom-weaver/commit/e704e681fa988ad88fea0856385b7ddc371b8ef1))
* **webapp:** redirect www to the bare apex ([7175fe6](https://github.com/brandonocasey/rom-weaver/commit/7175fe6e0b6428d69c874919a9f1bc78195ad2f9))
* **webapp:** relabel donate link as tip ([c4aa94f](https://github.com/brandonocasey/rom-weaver/commit/c4aa94f836214b7919ec6894c3b322362c172e08))
* **webapp:** replace a patch from an archive ([a9e9049](https://github.com/brandonocasey/rom-weaver/commit/a9e9049cddffc13d3e1fecc638bd18cf503ba2e3))
* **webapp:** show accent colours as swatches, drop the channel URL override ([1aaf26b](https://github.com/brandonocasey/rom-weaver/commit/1aaf26b2d3f4bb19d5dbcbba8176f80cd3892a13))
* **webapp:** virtualize log dialog trace list ([4f34205](https://github.com/brandonocasey/rom-weaver/commit/4f3420583635310348982440bba78414c1c2aac9))
* **webapp:** warn on doubled output extension ([f1bea83](https://github.com/brandonocasey/rom-weaver/commit/f1bea83f8bd210593cac833eb8ad2c810eb394eb))


### Bug Fixes

* **app:** gate bundle entry outputChecks to chain-prefix selections ([567ed81](https://github.com/brandonocasey/rom-weaver/commit/567ed810f4548d3eb21bc5589c362350196b9702))
* **app:** verify no-evidence patches against base ([dd5668a](https://github.com/brandonocasey/rom-weaver/commit/dd5668a0aee7e7a15f819d77a03b33b62b99be2e))
* **browser:** stabilize workflow staging ([eba0510](https://github.com/brandonocasey/rom-weaver/commit/eba0510cb2874f10ddac67079a34f8d2ef8370ed))
* **bundle:** host schema $id on github pages ([e5be829](https://github.com/brandonocasey/rom-weaver/commit/e5be829b90a3ae91f97674f57825eb373ee892a6))
* **bundle:** point schema $id at rom-weaver.com ([4ada54f](https://github.com/brandonocasey/rom-weaver/commit/4ada54f39b3b3a9dd0abaeefc24719d7cf02f3eb))
* **cargo:** make workspace crates publishable ([#24](https://github.com/brandonocasey/rom-weaver/issues/24)) ([1b87942](https://github.com/brandonocasey/rom-weaver/commit/1b87942e00734c0caba0f5b6da79984f59682b27))
* **cargo:** restore xdvdfs dev-dependencies dropped by publish metadata ([8d75a39](https://github.com/brandonocasey/rom-weaver/commit/8d75a39892d2e392576a84d14e3a9338daae10a5))
* **chd:** bound split checksum workers ([2e95883](https://github.com/brandonocasey/rom-weaver/commit/2e9588368f8985bf5909c89b1b85454c88703711))
* **checksum:** corroborate snes copier header detection ([5a12cbe](https://github.com/brandonocasey/rom-weaver/commit/5a12cbe7daa76bb1ea2a4a4b5b495bc15c8a4bee))
* **ci:** drop --offline from third-party license metadata ([535299b](https://github.com/brandonocasey/rom-weaver/commit/535299bd0bff24197574506a729c300f6e7212c0))
* **ci:** let the Rust gate cancel with the run instead of failing ([#60](https://github.com/brandonocasey/rom-weaver/issues/60)) ([437353b](https://github.com/brandonocasey/rom-weaver/commit/437353b61dbe9dd3fa1e9f5feff46a4bc14e62f4))
* **ci:** match cloudflare already-exists error code 8000002 ([a990607](https://github.com/brandonocasey/rom-weaver/commit/a990607822db4ac395773590a6f18d63158b5e3a))
* **ci:** repair the pipeline from toolchain provisioning through e2e ([#13](https://github.com/brandonocasey/rom-weaver/issues/13)) ([670adab](https://github.com/brandonocasey/rom-weaver/commit/670adabbe297fe97050d8b1282df12b4f7dfcf26))
* **ci:** resolve Windows CLI binaries ([354adc7](https://github.com/brandonocasey/rom-weaver/commit/354adc776be41c57883edba2fe5ef10002a0b29d))
* **ci:** unbreak npm ci and the release workflow's pre-checkout gh calls ([#31](https://github.com/brandonocasey/rom-weaver/issues/31)) ([e945c2a](https://github.com/brandonocasey/rom-weaver/commit/e945c2abcb5822f4149720cf617b5e53560d4beb))
* **ci:** use cross-spawn for npm publishing ([cfc1e9b](https://github.com/brandonocasey/rom-weaver/commit/cfc1e9b3d6a0773ff62a6551ddf0236b022ed87d))
* **ci:** use npm.cmd on Windows ([0edab6a](https://github.com/brandonocasey/rom-weaver/commit/0edab6ab1fce39f2c3c59ffbba1906386e078c03))
* **cli:** align smoke and man packaging ([4a1ab01](https://github.com/brandonocasey/rom-weaver/commit/4a1ab0169dca3aea826063e9ada45cbdfebe5726))
* **cli:** migrate remaining wasm payloads, scripts, and expect/assume edges ([4ad7de3](https://github.com/brandonocasey/rom-weaver/commit/4ad7de386a480fc7a50493d83d08a85bf1e5ba19))
* **cli:** reject patch output aliases ([d4cf798](https://github.com/brandonocasey/rom-weaver/commit/d4cf798b6e1d71dc2750cd675af180b7b5e8357d))
* **cli:** silence bundle context warning ([7b53012](https://github.com/brandonocasey/rom-weaver/commit/7b53012a95ffdda842668f0077ad35a34aaf8cc5))
* **cli:** update user-facing strings that named removed flags ([5a9e7e2](https://github.com/brandonocasey/rom-weaver/commit/5a9e7e2bf165fac677934c5dd277093b82111375))
* **config:** exclude vendored rust from fmt gate ([9f38de5](https://github.com/brandonocasey/rom-weaver/commit/9f38de516089297565e78a52af0f02845240fec8))
* **containers:** make extraction transactional ([abf0c6e](https://github.com/brandonocasey/rom-weaver/commit/abf0c6e10c6bd0542935337f512031d654c88ef8))
* **core:** report compression worker panics ([ba2d92d](https://github.com/brandonocasey/rom-weaver/commit/ba2d92d2aab783b2a432735467f19b8daf125238))
* **deps:** restore vendor submodule gitlinks ([6c737be](https://github.com/brandonocasey/rom-weaver/commit/6c737be0f3efe28be79086b9c3f62e8d9d3364f4))
* **docker:** let the CLI image run as any --user ([7d01bec](https://github.com/brandonocasey/rom-weaver/commit/7d01beccef74ae0cf6ca790755fe4b0a9340d4a2))
* **docker:** make the build caches actually cache ([#46](https://github.com/brandonocasey/rom-weaver/issues/46)) ([c0f913b](https://github.com/brandonocasey/rom-weaver/commit/c0f913b129bed0c3be8140d4c3e5b6c69c893795))
* **docker:** set pipefail for piped builder RUNs ([e42bc80](https://github.com/brandonocasey/rom-weaver/commit/e42bc80b1d8e17b51093720956eb7aa051bbef6a))
* **docs:** stop doctoc rewriting non-markdown files ([e3f09b2](https://github.com/brandonocasey/rom-weaver/commit/e3f09b2cf2d12f40c2b337ba923a87280d4ab0be))
* **e2e:** pass inputs with explicit flags ([5c58a6c](https://github.com/brandonocasey/rom-weaver/commit/5c58a6cf1ccee2f8ecb492520f2392a549ff6f4c))
* **gdrom:** harden ISO writer layout ([e4b34cd](https://github.com/brandonocasey/rom-weaver/commit/e4b34cd5843b434fc9efd5c4c38c5ec4211a7572))
* **libarchive:** relay 7z LZMA2 MT progress while a drain waits on a worker ([#61](https://github.com/brandonocasey/rom-weaver/issues/61)) ([2dd0011](https://github.com/brandonocasey/rom-weaver/commit/2dd0011c6f157fb4805f1b85e036dd85e801e8a0))
* **metadata:** normalize author name ([2464b90](https://github.com/brandonocasey/rom-weaver/commit/2464b905a72a68c4a3ff556da1e670c54e54cc8f))
* **nod:** resync vendored fork with upstream, dropping read-on-main ([3b982cf](https://github.com/brandonocasey/rom-weaver/commit/3b982cfbcc0af1148a2b6ef054307a84af9465d4))
* **prototype:** refine narrow layout ([73e3605](https://github.com/brandonocasey/rom-weaver/commit/73e360536cd4955de3fa4f0f3e86688dc25ef9de))
* **pwa:** serialize COEP mode hydration ([2d25aeb](https://github.com/brandonocasey/rom-weaver/commit/2d25aebd81ea60d469977a6bb6b5a7c7a864e238))
* **react:** anchor update banner to measured dock height ([440839a](https://github.com/brandonocasey/rom-weaver/commit/440839a2ee26f58fc458546b73082a26188dbe79))
* **react:** avoid dead iOS save fallback ([aac1aea](https://github.com/brandonocasey/rom-weaver/commit/aac1aea1984dab3fad75db3b1cb944b05283c774))
* **react:** clarify empty workflow motion ([53ba085](https://github.com/brandonocasey/rom-weaver/commit/53ba08501d21535b68de97217510d4a2051039f4))
* **react:** clarify output header mode ([c52cb5d](https://github.com/brandonocasey/rom-weaver/commit/c52cb5d7de3da274117c4903f0a6a541e86c0509))
* **react:** cluster mobile masthead tools, 44px touch targets ([a814786](https://github.com/brandonocasey/rom-weaver/commit/a81478602ae3b1d29f4e95ee1ae163fc6c3de4a0))
* **react:** commit pointer reorders reliably ([c711442](https://github.com/brandonocasey/rom-weaver/commit/c7114429786fe3c1f00584bae55b0e75d020de83))
* **react:** drop empty patch options drawers outside bundle-edit mode ([cebc6a4](https://github.com/brandonocasey/rom-weaver/commit/cebc6a43b0324f394f5dcd56a8f5e00b98d4077e))
* **react:** fall back to a generic drop-input label ([fac1399](https://github.com/brandonocasey/rom-weaver/commit/fac13992d0022102b0a54e2dbbe80cec063027d1))
* **react:** fit label and hash on one line at 300px ([bca426c](https://github.com/brandonocasey/rom-weaver/commit/bca426cb3b07e9b4160ed7f9e9b9efd3211cd6fd))
* **react:** flatten hero drop-zone crossfade on tab switch ([b2f4785](https://github.com/brandonocasey/rom-weaver/commit/b2f4785b68aa0e77826caeca5b1346a65b56ed82))
* **react:** gate nested chd split ([67db530](https://github.com/brandonocasey/rom-weaver/commit/67db530ba006c8d931658da41c91ef5dad34f1c5))
* **react:** harden runner lifecycle ([e66bddc](https://github.com/brandonocasey/rom-weaver/commit/e66bddc78c03fd8a9a5a6792fa1ad6fdaf21539f))
* **react:** header pin on the meta line, themed check add/remove, edits re-verify ([4dd65fc](https://github.com/brandonocasey/rom-weaver/commit/4dd65fcab94cf0645118f2f01fd9a674f05e0c91))
* **react:** hide internal operations scratch dir from surfaced paths ([b6621b8](https://github.com/brandonocasey/rom-weaver/commit/b6621b8a579727aba89497757c360f29020ac2f1))
* **react:** hold long hashes to one line ([c0578f8](https://github.com/brandonocasey/rom-weaver/commit/c0578f8ea5fc7d14a230257aa908ff9cbca8ef52))
* **react:** inset checks chip and hint from frame ([163d786](https://github.com/brandonocasey/rom-weaver/commit/163d786eb936626dd8c504f10685221303ce2f02))
* **react:** integrate tools input hero ([473ccc6](https://github.com/brandonocasey/rom-weaver/commit/473ccc67e3da03d0a921699c81c0904eae6b0ee5))
* **react:** isolate ios wasm workers ([46538f4](https://github.com/brandonocasey/rom-weaver/commit/46538f41eb4da37e22ed84e031e3491f414daf32))
* **react:** isolate runtime output lifetimes ([3b8faae](https://github.com/brandonocasey/rom-weaver/commit/3b8faaed3556aeaf98bf4cb1f98fd38c94b413b0))
* **react:** keep help popovers visible ([3293019](https://github.com/brandonocasey/rom-weaver/commit/329301905af585f045edcd8d548d9bb26766ffba))
* **react:** keep mobile update toast in flow ([652ed93](https://github.com/brandonocasey/rom-weaver/commit/652ed93d4eee72fabb732dcb2e37b0f605232fc5))
* **react:** keep staged patch names visible ([4edde8f](https://github.com/brandonocasey/rom-weaver/commit/4edde8fd7dda169b2340fb7288f5bd5b8ac53858))
* **react:** label bundle action format ([961c9db](https://github.com/brandonocasey/rom-weaver/commit/961c9db1a81256ef5bf6ecfefbcb90835cf48a88))
* **react:** ladder down configured shared-memory max ([78477c1](https://github.com/brandonocasey/rom-weaver/commit/78477c18c3c36fd6f6f88a3cf7e28707858db0b7))
* **react:** limit quota error context ([25acbc0](https://github.com/brandonocasey/rom-weaver/commit/25acbc032af3d979a32956b3caf90bb73050ee4a))
* **react:** make mobile footer full width ([203eeec](https://github.com/brandonocasey/rom-weaver/commit/203eeecd0031102f5342933c82cd8a13b1a35b5e))
* **react:** match paired BYTES check seam to row edges ([6dd6904](https://github.com/brandonocasey/rom-weaver/commit/6dd690436e028f601fd675998b66bfe2e7c2e995))
* **react:** meet WCAG 2.2 target-size + contrast in patch UI ([366ced3](https://github.com/brandonocasey/rom-weaver/commit/366ced3b8a8e1e8167504bd5d6ac16c89eb0fb89))
* **react:** move mobile nav to masthead ([cf21be1](https://github.com/brandonocasey/rom-weaver/commit/cf21be1b6979e6267786b6998505b9d4d07b7f7e))
* **react:** move Select all toolbar to bottom of patch-select modal ([07c52f3](https://github.com/brandonocasey/rom-weaver/commit/07c52f3f9055c27f72319ac7f1d140892448f367))
* **react:** own OPFS-backed source lifetimes ([51ad4f5](https://github.com/brandonocasey/rom-weaver/commit/51ad4f55a76851f8884e262833cc54d164ed2959))
* **react:** pair short expected-rom check rows like the resolved card ([bfa7f40](https://github.com/brandonocasey/rom-weaver/commit/bfa7f4099520add533c51f348a2096274de2f6a2))
* **react:** polish pinned output step and output-name alignment ([a7d3267](https://github.com/brandonocasey/rom-weaver/commit/a7d326752b9201ec1d469a021432a27ddca98535))
* **react:** preserve staged source identity ([7861299](https://github.com/brandonocasey/rom-weaver/commit/7861299a2a4b3e6029fabdc55d3f33a95cc8737a))
* **react:** prevent mobile footer overflow ([bcc74f7](https://github.com/brandonocasey/rom-weaver/commit/bcc74f7dfba05170c90efe70644988ef2292ba75))
* **react:** reconcile strict lint rebase ([367ae8b](https://github.com/brandonocasey/rom-weaver/commit/367ae8ba6de1ce99708862fc1550f06d4bb2c2d2))
* **react:** recover dropped files without directory entries ([e4613d8](https://github.com/brandonocasey/rom-weaver/commit/e4613d85c09a9a1485e9ed35b9158a3a4ba46840))
* **react:** rename output for enabled patches ([467f96e](https://github.com/brandonocasey/rom-weaver/commit/467f96e9a39c6a6adb06a6683d75f34f4063e2ec))
* **react:** report active extraction time ([99d5400](https://github.com/brandonocasey/rom-weaver/commit/99d5400ef31fe18e96f7aa7106803082983e7c76))
* **react:** reveal workflows during staging ([5fe2e4a](https://github.com/brandonocasey/rom-weaver/commit/5fe2e4acbc7ca28c2c824afbfc6cb28e82c14da9))
* **react:** satisfy biome defaults ([73c916b](https://github.com/brandonocasey/rom-weaver/commit/73c916b7f6eea0575012193441cbec912ad0e2c9))
* **react:** satisfy strict lint checks ([b0fb057](https://github.com/brandonocasey/rom-weaver/commit/b0fb05736c8f3dd54d76653013796207b6aa6fcc))
* **react:** serialize apply drop routing ([1f4f008](https://github.com/brandonocasey/rom-weaver/commit/1f4f008970ea9e3959e2e8d13fe9bdce2711bf73))
* **react:** share the url hash between the tab router and bundle-edit mode ([881462e](https://github.com/brandonocasey/rom-weaver/commit/881462e9b52e1b34c5f00c80020b012311926d71))
* **react:** sharpen weave hero copy to decompressed-rom + download framing ([0c5df9e](https://github.com/brandonocasey/rom-weaver/commit/0c5df9e547a553f78fa2fca52866e1622b302b17))
* **react:** shorten build version display ([baac954](https://github.com/brandonocasey/rom-weaver/commit/baac954c707ccaba15858e290128fbd1813d0b85))
* **react:** show extract chain for bundle inputs ([29297e8](https://github.com/brandonocasey/rom-weaver/commit/29297e874c2872a090802fdbd3fbff9cb021af77))
* **react:** stabilize browser input staging ([089c81c](https://github.com/brandonocasey/rom-weaver/commit/089c81ce711bba20792769dacce05ae10af7992d))
* **react:** stop ios lag and view-transition flicker ([5b5b6fb](https://github.com/brandonocasey/rom-weaver/commit/5b5b6fbb2c2342b5c8899d6d69c042c03989293a))
* **react:** stop wiping shared OPFS storage ([2dcad83](https://github.com/brandonocasey/rom-weaver/commit/2dcad8380475765b34de6e4d2729595a6fb15bd5))
* **react:** strip operations scratch dir from patch selection breadcrumbs ([d0f024e](https://github.com/brandonocasey/rom-weaver/commit/d0f024e49bb903b3dd50da3c55ba073dc5713aab))
* **react:** unify check-value sizing, hold one line at 300px ([62afeff](https://github.com/brandonocasey/rom-weaver/commit/62afeff800e2ea7f9d6693e68709fd9cc990dbda))
* **react:** unify form control text size on ios ([a78e69e](https://github.com/brandonocasey/rom-weaver/commit/a78e69e72c86823ca4b3cc44cd2ed804140ce3db))
* **react:** update project links ([1b0c597](https://github.com/brandonocasey/rom-weaver/commit/1b0c5978876e3a25f4568d2a6f934efbb27abea2))
* **react:** use server.ws for vite hmr options ([3a4d11b](https://github.com/brandonocasey/rom-weaver/commit/3a4d11b6f99e294848a59169fe663b83c1f2f8a5))
* **react:** widen single patch card ([34233f0](https://github.com/brandonocasey/rom-weaver/commit/34233f03cbf396320232188b143ed358d2594dad))
* **release:** aggregate prerelease changelogs ([#22](https://github.com/brandonocasey/rom-weaver/issues/22)) ([421618f](https://github.com/brandonocasey/rom-weaver/commit/421618f8df984ce87baf8f3d46c47a0bf1947821))
* **release:** keep prereleases off latest for npm and docker ([651c1ac](https://github.com/brandonocasey/rom-weaver/commit/651c1ac78c066a4f9607eef7891dcd6dc073a35d))
* **release:** name the prerelease channel beta everywhere ([401c105](https://github.com/brandonocasey/rom-weaver/commit/401c105312c80b75180cc7b3f51952cb5ac951e3))
* resolve open CodeQL security alerts ([#29](https://github.com/brandonocasey/rom-weaver/issues/29)) ([43f49fd](https://github.com/brandonocasey/rom-weaver/commit/43f49fde351149c8f201f426754717c2152dadbf))
* **rust:** remove lint suppression debt ([6064640](https://github.com/brandonocasey/rom-weaver/commit/6064640cc3e216bca51a28323b3c6de5ba62d733))
* **vendor:** repair vendored test targets exposed by workspace membership ([12c6b91](https://github.com/brandonocasey/rom-weaver/commit/12c6b91f1d06f4582b8cc22c5f5bba9d64046ec3))
* **wasm:** add multi-select host import ([c624824](https://github.com/brandonocasey/rom-weaver/commit/c6248245b4d3a065c5ec17f7215efdefaba7a1c9))
* **webapp:** align log header controls ([6e5ae23](https://github.com/brandonocasey/rom-weaver/commit/6e5ae2350be5e9d7f2bd17edc2d99647227d93ac))
* **webapp:** cancel pending-drop timers on unmount ([#49](https://github.com/brandonocasey/rom-weaver/issues/49)) ([aba587d](https://github.com/brandonocasey/rom-weaver/commit/aba587d0e1541d8da5722740ecfa4d37748a31fa))
* **webapp:** compress the generated service worker ([abfb014](https://github.com/brandonocasey/rom-weaver/commit/abfb0149084d68d565201509b8471e864236065d))
* **webapp:** derive nested thread worker URL from the worker's own script ([#30](https://github.com/brandonocasey/rom-weaver/issues/30)) ([e04e8fd](https://github.com/brandonocasey/rom-weaver/commit/e04e8fd2e6ebc1e2d9c1dea36b73c7a22bbe1d55))
* **webapp:** drop CNAME from the static asset copy list ([3e0ab2e](https://github.com/brandonocasey/rom-weaver/commit/3e0ab2e75bd92022998f8d42f542b949bccc0d60))
* **webapp:** emit gzip siblings alongside brotli ([5fd2e07](https://github.com/brandonocasey/rom-weaver/commit/5fd2e07db1e33800614429de6193c9e6e3e716b9))
* **webapp:** group discs during staging ([c583163](https://github.com/brandonocasey/rom-weaver/commit/c583163a89d7a051984e43052ecd0edc3289d6f5))
* **webapp:** keep chained patch verdicts through readiness ([0825c43](https://github.com/brandonocasey/rom-weaver/commit/0825c43e835bba48b272e2781238a19560be997f))
* **webapp:** keep log actions right aligned ([5b80433](https://github.com/brandonocasey/rom-weaver/commit/5b80433ea55d64316c4e038f5dad67628f30e552))
* **webapp:** keep progress cancel off the bar on phones ([334e703](https://github.com/brandonocasey/rom-weaver/commit/334e7033d532c8253b8fa9df16a66ca206f7c891))
* **webapp:** move disc checksum timing ([3a957ad](https://github.com/brandonocasey/rom-weaver/commit/3a957adf6fe5d19952513ba8ec2cff793b988da4))
* **webapp:** patch brace-expansion DoS advisories ([e7be870](https://github.com/brandonocasey/rom-weaver/commit/e7be87020f941bf6379502b0d2ddb2879517bf9d))
* **webapp:** preserve patchless output extension ([82ddaf9](https://github.com/brandonocasey/rom-weaver/commit/82ddaf92fbb769a8c506b7356257b8a792224e74))
* **webapp:** preserve staging fallbacks ([37c7847](https://github.com/brandonocasey/rom-weaver/commit/37c7847b7fd7abccfd1b114c0fd7afe8436dd3ae))
* **webapp:** prevent duplicate validation ([c2d4326](https://github.com/brandonocasey/rom-weaver/commit/c2d43264cf857a7508d90591fe96100546b8e875))
* **webapp:** regenerate first-weave sample at bundle v1 ([f7948b0](https://github.com/brandonocasey/rom-weaver/commit/f7948b009bacb08d71bac841db5138e6b82d5549))
* **webapp:** restore Create tab label ([1219dbe](https://github.com/brandonocasey/rom-weaver/commit/1219dbe39a73298e423cbc7b44c6817881824985))
* **webapp:** retire stale download when new files are dropped ([bc83d2f](https://github.com/brandonocasey/rom-weaver/commit/bc83d2fe63ce13051140398587793e4ea92e1eb7))
* **webapp:** retry OPFS removal while a handle is closing ([59644dc](https://github.com/brandonocasey/rom-weaver/commit/59644dc2d657fc6c290845866ebfb2cd453d9060))
* **webapp:** settle bundle verification ([fa57fa9](https://github.com/brandonocasey/rom-weaver/commit/fa57fa98cdda27c1bb8ac46be270039f78bb167c))
* **webapp:** show extracted files in drawer ([5b41a02](https://github.com/brandonocasey/rom-weaver/commit/5b41a0289724554903e22f31f16a115e8a3b551d))
* **webapp:** stack create sources and seat the swap hinge ([b5788ca](https://github.com/brandonocasey/rom-weaver/commit/b5788cad01d2d054873ee188afb08ee69a7049df))
* **webapp:** trace page-wide file drops ([8c68498](https://github.com/brandonocasey/rom-weaver/commit/8c68498a8450f393457121fa7a46e72b0ed15370))


### Performance Improvements

* **app:** batch independent patch validation into one wasm call ([c5a7063](https://github.com/brandonocasey/rom-weaver/commit/c5a7063a354a5876aa774cc34832ea1dd2ad46c1))
* **app:** skip container probe cascade for identified patch entries ([da5bd83](https://github.com/brandonocasey/rom-weaver/commit/da5bd8333f0fc65fa4c3f9cb280ee012de5a4c4c))
* **ci:** cache nightly wasm artifact ([3d8c290](https://github.com/brandonocasey/rom-weaver/commit/3d8c2900a632608bfb334fccddedaecacc682300))
* **ci:** shorten required workflow path ([7512274](https://github.com/brandonocasey/rom-weaver/commit/7512274f7805089d23610b960a3b12b608854854))
* **ci:** split macOS and webapp jobs off the critical path ([#62](https://github.com/brandonocasey/rom-weaver/issues/62)) ([ff4fa53](https://github.com/brandonocasey/rom-weaver/commit/ff4fa5338922a4924156623dacb920fd65d13a31))
* **core:** cache shared file blocks ([734df40](https://github.com/brandonocasey/rom-weaver/commit/734df40a1406f942aece88f006e56151b59e3054))
* **react:** defer mobile runner eviction until work drains ([d60f4ac](https://github.com/brandonocasey/rom-weaver/commit/d60f4ac2b2b05afc8bffce9686e8e05996e125c0))
* **react:** release idle warmup runner ([d143018](https://github.com/brandonocasey/rom-weaver/commit/d1430186d070fd25ab2e91bb12c6b0b4a5a169b5))
* **react:** reuse warm wasm runner for light ops on apple mobile ([98f6dc8](https://github.com/brandonocasey/rom-weaver/commit/98f6dc8b0b0bb1314693499bf31007731ea154a2))
* **react:** skip deep validation for disabled patches ([48f8607](https://github.com/brandonocasey/rom-weaver/commit/48f86070c59b7219f2e4a5c1d1e14a8e8ad6db1a))
* **release:** reuse native build artifacts ([c5e5836](https://github.com/brandonocasey/rom-weaver/commit/c5e58367dcb0c0f6865f00d1a8d0958dd24c6d40))
* **release:** reuse tested wasm artifact ([524ec78](https://github.com/brandonocasey/rom-weaver/commit/524ec78209425711a821674e56af32f2c259882a))
* **webapp:** re-stage only the swapped patch on replace ([1b8f550](https://github.com/brandonocasey/rom-weaver/commit/1b8f5502151315c1aa5599d6de4e215c5cab5641))
* **webapp:** reduce first-drop latency ([a36b5b3](https://github.com/brandonocasey/rom-weaver/commit/a36b5b383512622efd5e15c769834053aa4264a1))


### Reverts

* **ci:** drop the Windows Rust toolchain cache ([#56](https://github.com/brandonocasey/rom-weaver/issues/56)) ([#58](https://github.com/brandonocasey/rom-weaver/issues/58)) ([9cc557a](https://github.com/brandonocasey/rom-weaver/commit/9cc557a49036cd3c72d5f475ed788e880012be94))
* **nod:** remove split codec gates ([2490c37](https://github.com/brandonocasey/rom-weaver/commit/2490c3721b781bf1c9ebfc38d47a7863ee14b388))
* **react:** drop pinned mobile output step ([ffa5371](https://github.com/brandonocasey/rom-weaver/commit/ffa53717eeaa4e3092c0c14fa54763ee21267a5d))


### Documentation

* **readme:** mark 0.6.3 first public release ([58a3351](https://github.com/brandonocasey/rom-weaver/commit/58a3351d4824ef3b81afddc45a9c2e7f192158e3))
* **readme:** mark 0.6.4 first public release ([09c29a5](https://github.com/brandonocasey/rom-weaver/commit/09c29a5ddabb13ff590edfd6ad379b8588d9fa55))


### Code Refactoring

* **cli:** unify arg structs, filter enum, expect/assume tokens ([f2ccf9e](https://github.com/brandonocasey/rom-weaver/commit/f2ccf9e55472715f593f1fe6e6b66b1c588dedbc))
* **webapp:** rename workerThreads to threads ([443604f](https://github.com/brandonocasey/rom-weaver/commit/443604fe8f1cb98a3ac68c154955464e089c42e4))


### Continuous Integration

* **release:** build releases as drafts so immutability works ([#44](https://github.com/brandonocasey/rom-weaver/issues/44)) ([30478f6](https://github.com/brandonocasey/rom-weaver/commit/30478f60e397c703f560514f4f4e0a70f04a3f76))

## [0.6.4](https://github.com/brandonocasey/rom-weaver/compare/v0.6.3...v0.6.4) (2026-07-22)


### ⚠ BREAKING CHANGES

* **bundle:** reset bundle format to v1
* **cli:** unify arg structs, filter enum, expect/assume tokens
* **webapp:** the React form components' workerThreads prop is now threads.
* rename manifests to bundles

### Features

* **app:** basis-aware chain verification at apply time ([c50fc06](https://github.com/brandonocasey/rom-weaver/commit/c50fc06de47821cee388080a522b3de9c972c1fb))
* **app:** detect bundles by content not filename ([fda5e2f](https://github.com/brandonocasey/rom-weaver/commit/fda5e2f4f728ceea4df1db1098f0490cc4194e35))
* **app:** per-patch basis field in the bundle schema (v2) ([18ac390](https://github.com/brandonocasey/rom-weaver/commit/18ac390b444d91242808af44c2473d41160c7a68))
* **app:** verification planner + patch-validate --plan ([c53d073](https://github.com/brandonocasey/rom-weaver/commit/c53d073ca02f8111d5d925ddbe32df4b4abae8f0))
* **bundle:** preserve metadata on replacement ([a69cf5e](https://github.com/brandonocasey/rom-weaver/commit/a69cf5e97676568e859a862b82c24fafb2ca072f))
* **bundle:** reset bundle format to v1 ([91abe6f](https://github.com/brandonocasey/rom-weaver/commit/91abe6fcca8e424dbc833abcabece54bae19c6f9))
* **cargo:** publish workspace crates ([92135f9](https://github.com/brandonocasey/rom-weaver/commit/92135f9a9da456038eb026e591fe3b042b8a1018))
* **ci:** add pull request preview deployments ([5386f6f](https://github.com/brandonocasey/rom-weaver/commit/5386f6fdf16163de06e48542b051a7e675bcf63f))
* **ci:** cascade webapp deploys down the channel ladder ([521e696](https://github.com/brandonocasey/rom-weaver/commit/521e6960d272efb89bc8d4dbc967885af115e67b))
* **cli:** accept '-' stdin input for checksum and probe ([aedb4cc](https://github.com/brandonocasey/rom-weaver/commit/aedb4ccd78ebafb6053651b085e314d62e44a013))
* **cli:** add --color/--no-color, completions, unify entry ([b88bfba](https://github.com/brandonocasey/rom-weaver/commit/b88bfba5298f3e53e352887b516b3bf3c3f5f583))
* **cli:** add configurable log levels ([13a7775](https://github.com/brandonocasey/rom-weaver/commit/13a77754bfb02fbb621752bfaa1aac2ae3e06950))
* **cli:** add dependency trace flag ([a98891f](https://github.com/brandonocasey/rom-weaver/commit/a98891ffa5f0d32943267c8cb42bc5a94fdc8d50))
* **cli:** add prebuilt install methods ([23a2197](https://github.com/brandonocasey/rom-weaver/commit/23a2197ed6b848d85e1bfec3cf3cda96fcf62c17))
* **cli:** add weave alias for patch apply ([4653c0e](https://github.com/brandonocasey/rom-weaver/commit/4653c0e02102b94830bade3ec515b1529d12d9d4))
* **cli:** preflight input and output access ([f757fd9](https://github.com/brandonocasey/rom-weaver/commit/f757fd9bbd8780f1353af1b4232b4f35ecb3ea96))
* **cli:** publish native npm packages ([18544a2](https://github.com/brandonocasey/rom-weaver/commit/18544a27b36306b21a74711c4ab5f40c1d30e204))
* **cli:** unify bundle with apply + schema authoring ([6c088a0](https://github.com/brandonocasey/rom-weaver/commit/6c088a06e64c3a0f5aca53bc4e2dca91292c8339))
* **core:** granular patch check scopes ([636c796](https://github.com/brandonocasey/rom-weaver/commit/636c796e6f9828d2b68c1e92f58c1baa9aa9ba7a))
* **core:** name the path an i/o failure blames ([f442b29](https://github.com/brandonocasey/rom-weaver/commit/f442b29708d9271d4997bb29e7d2c49e4a875317))
* **docker:** publish major series tag from 1.0.0 on ([1bed0f0](https://github.com/brandonocasey/rom-weaver/commit/1bed0f02a7323f335ef9152338b4c5a499f4b309))
* **manifest:** reuse staged export sources ([4836b8d](https://github.com/brandonocasey/rom-weaver/commit/4836b8d08b8ab717c6c7a5c9ed35461d24c4bfa4))
* **patch:** add editable patch version/author metadata ([a3598e2](https://github.com/brandonocasey/rom-weaver/commit/a3598e23286d093801adb3b34bb47a6e67172c49))
* **patch:** add format-aware preflight ([57c56ba](https://github.com/brandonocasey/rom-weaver/commit/57c56ba5e31b8863e30f4369da4ecb19352d0322))
* **patches:** add typed Solid metadata ([a6bfa29](https://github.com/brandonocasey/rom-weaver/commit/a6bfa29b5c20d23a8acadf2ad33b1440c9e23d97))
* **patches:** auto-detect N64 byte order ([0dc3afd](https://github.com/brandonocasey/rom-weaver/commit/0dc3afdbf735a4926513c1e898d9de9084e78a37))
* **patches:** report normalized whole-file endpoint metadata ([ce4bf9f](https://github.com/brandonocasey/rom-weaver/commit/ce4bf9fc5a0f3a7a4306d758213e7a8e7e7ca4bc))
* **prototype:** add ROM edge cases ([f70e9dc](https://github.com/brandonocasey/rom-weaver/commit/f70e9dcb6fb9ed03d518e4a84fb1ad13d49a5896))
* **prototype:** explore patch layout ([f883ddf](https://github.com/brandonocasey/rom-weaver/commit/f883ddfef47838355a62d242e847afa649e34bfe))
* **react:** add guarded page reset ([889c217](https://github.com/brandonocasey/rom-weaver/commit/889c21741c43bf6067038e90ebeac39e4d0d7337))
* **react:** add host OPFS ingest ([1576031](https://github.com/brandonocasey/rom-weaver/commit/1576031c42fba1ef0747f87b09f9349657fc9281))
* **react:** add license attribution to settings dialog ([c028a0b](https://github.com/brandonocasey/rom-weaver/commit/c028a0b6454b213bc4ee59cfba0f651a4c6efccf))
* **react:** add mobile-forward webapp ([f75cbc6](https://github.com/brandonocasey/rom-weaver/commit/f75cbc6b3ca3d649dc91428a51a6d3baa864b6e0))
* **react:** animate input identification ([b52a3b4](https://github.com/brandonocasey/rom-weaver/commit/b52a3b499f76ef7fdea181f84bab055268bb99de))
* **react:** author basis select + basis frozen into bundle exports ([d910b63](https://github.com/brandonocasey/rom-weaver/commit/d910b63195deb48833d8cb955cd5eb65c3240a62))
* **react:** bundle-edit mode gates authoring behind an explicit editor ([78dbf07](https://github.com/brandonocasey/rom-weaver/commit/78dbf07c3c0751c0ef879bbb5f3105c05b7b3b47))
* **react:** bytes field in patch verification and slotted expected-rom look ([c13a95c](https://github.com/brandonocasey/rom-weaver/commit/c13a95c9241b872349dae7765acefe8ffc80c8db))
* **react:** chain verdict chips + one-click order fix ([eb5e0e0](https://github.com/brandonocasey/rom-weaver/commit/eb5e0e08d7f3c7413037221d6c82428985aaeb85))
* **react:** content-probe non-canonical bundle json on drop ([19c3b79](https://github.com/brandonocasey/rom-weaver/commit/19c3b7913580881d8af1389137c7e5845e2d8849))
* **react:** edit patch name and description inline on the card in bundle-edit mode ([e3983e8](https://github.com/brandonocasey/rom-weaver/commit/e3983e8325f4c09463efff0d1907342130e58b73))
* **react:** empty-state landing hero ([e78d66a](https://github.com/brandonocasey/rom-weaver/commit/e78d66a80de792c3e0e38c7cbcd435de51b5dbff))
* **react:** fell-line drop-zone hero ([0099b8b](https://github.com/brandonocasey/rom-weaver/commit/0099b8bf3bc87613e84362b34f4b5170dc5149cd))
* **react:** fluid rhythm tokens across viewports ([8292eba](https://github.com/brandonocasey/rom-weaver/commit/8292eba841251a9cc7010191018172d9f8a6b8b5))
* **react:** format-aware bundle export action label ([a8ec95a](https://github.com/brandonocasey/rom-weaver/commit/a8ec95a6ae9fc588d5ee6727bac59d41a6202432))
* **react:** gate beta workflow navigation ([d9a181a](https://github.com/brandonocasey/rom-weaver/commit/d9a181a866427920fe483e221fa230a0f31ae70e))
* **react:** improve patch reorder controls ([017affa](https://github.com/brandonocasey/rom-weaver/commit/017affa71006314052a5e566ebba6af8410a8cd4))
* **react:** label apply timing and manifest export progress ([bbe8adc](https://github.com/brandonocasey/rom-weaver/commit/bbe8adc684ecaf39f37fc3dc207709710fc02eff))
* **react:** localize chain verification chrome + disc-track actuals fix ([3a92e34](https://github.com/brandonocasey/rom-weaver/commit/3a92e3461e1a62f10d7bda5c28b17e824ec99256))
* **react:** log startup config ([aca0ac5](https://github.com/brandonocasey/rom-weaver/commit/aca0ac55aa4d3a94909f47be81333094ec118392))
* **react:** make manifest export opt-in ([9b3fa3a](https://github.com/brandonocasey/rom-weaver/commit/9b3fa3a4b5dd5e98d84981ea77a13237758ff435))
* **react:** make manifest exports re-downloadable ([0ca013f](https://github.com/brandonocasey/rom-weaver/commit/0ca013fd6525a8769b2a475a89119a509f495799))
* **react:** mark rom rows from the chain-input patch's own checks ([a440db1](https://github.com/brandonocasey/rom-weaver/commit/a440db1914d2bb73b2d211af3461a5aca69b8346))
* **react:** masthead tool labels on wide screens ([637048d](https://github.com/brandonocasey/rom-weaver/commit/637048d32fb523f5e47b9a88b6a4af45f02a8cb3))
* **react:** morph hero into add-row on bench fill ([dfbcf33](https://github.com/brandonocasey/rom-weaver/commit/dfbcf3314272e614f9aefc2e5de11f759ebcc713))
* **react:** move patch card actions into a three-dot menu ([241b069](https://github.com/brandonocasey/rom-weaver/commit/241b06929127a7855819d770eabda69415fd1daf))
* **react:** patch card name, description, and extract polish ([221a7a7](https://github.com/brandonocasey/rom-weaver/commit/221a7a71590c2c925cf64bde606f657a87cdf67a))
* **react:** pin output step and slim dock on mobile ([143ac41](https://github.com/brandonocasey/rom-weaver/commit/143ac412b9ce205a56dd17db87aa28541f0ef11d))
* **react:** plan-driven output verification line ([33fc898](https://github.com/brandonocasey/rom-weaver/commit/33fc89824091ed6764830be1b5937de03fffa979))
* **react:** plan-fed ROM Expected group + base-conflict notice ([e03b363](https://github.com/brandonocasey/rom-weaver/commit/e03b363771a3c8decc568e38d1142ac01b8273f7))
* **react:** plan-mode chain validation ([0ec8365](https://github.com/brandonocasey/rom-weaver/commit/0ec8365b27ea237e8d0ab00607353195ff94bca0))
* **react:** refine responsive apply workflow ([92fd5b3](https://github.com/brandonocasey/rom-weaver/commit/92fd5b3b8840870a3d6be9ff86fef6c136e08e45))
* **react:** remove report-issue button from log dialog ([2a6630d](https://github.com/brandonocasey/rom-weaver/commit/2a6630d1f49819fdd07ce311a53193aaf343b36e))
* **react:** rename apply workflow to weave ([bd22716](https://github.com/brandonocasey/rom-weaver/commit/bd22716bfa6c9a5cb486cd633d72c83c2a39d8af))
* **react:** rename the apply tab to weave with bundle-forward hero copy ([24aa367](https://github.com/brandonocasey/rom-weaver/commit/24aa36780dea3f2f204661410f869b4fc7f06d30))
* **react:** show bundle package as apply options readout ([e24b0a3](https://github.com/brandonocasey/rom-weaver/commit/e24b0a3094ad1cc7d4400313ffbf5b1ebf95b810))
* **react:** show bundle package dropdown in output options synced to settings ([0a5a25b](https://github.com/brandonocasey/rom-weaver/commit/0a5a25b5672cc97a8df60cf4c95badf242880351))
* **react:** show card-like ghost steps on desktop ([0f3aef9](https://github.com/brandonocasey/rom-weaver/commit/0f3aef9a748e9920c404b8f6b8b3f1726cff3ea7))
* **react:** streamline input hero ([68aa4be](https://github.com/brandonocasey/rom-weaver/commit/68aa4bea3850976d78381bcd9d1d1fa5bc1ec5e1))
* **react:** structured fault well for failed patch validation ([b91e3ce](https://github.com/brandonocasey/rom-weaver/commit/b91e3ce8f9286e5b43c3cc89662364e8febcc780))
* **react:** two-column wide-bench layout ([c3db8cb](https://github.com/brandonocasey/rom-weaver/commit/c3db8cb89c1e140512fc1a1ea7c8be71a67fa5f7))
* **react:** unify header chrome and drop footer ([108abbb](https://github.com/brandonocasey/rom-weaver/commit/108abbb1c8545bd729143e68c000a0ecdcfd19ee))
* **react:** unify patch checks into one editable drawer, drop bundle-author mode ([00fa1fa](https://github.com/brandonocasey/rom-weaver/commit/00fa1fa4b28dd688556c1a5913ccc9b3643b1bc9))
* **react:** unify patch meta control slot ([05dd16b](https://github.com/brandonocasey/rom-weaver/commit/05dd16bdc012af797d8a455989e679f603f4db50))
* **react:** verify entered patch checks against the ROM ([53699a8](https://github.com/brandonocasey/rom-weaver/commit/53699a8150bd50b00142cc51c9ff5479e3af1eab))
* rename manifests to bundles ([d77b897](https://github.com/brandonocasey/rom-weaver/commit/d77b8971097f3fe74c76689283db206157e5887e))
* **wasm:** forward configurable log levels ([8dc45c2](https://github.com/brandonocasey/rom-weaver/commit/8dc45c223b8718b6c73e4a58cf6238ff4a8c1c10))
* **wasm:** raise linear memory ceiling to 4gib ([2ada45c](https://github.com/brandonocasey/rom-weaver/commit/2ada45c51a9111275dcbbc6327dfe7ec71c51c5c))
* **webapp:** add create sample assets ([#63](https://github.com/brandonocasey/rom-weaver/issues/63)) ([5843528](https://github.com/brandonocasey/rom-weaver/commit/5843528b840ae0eeb136c45dd3a2213ab1726608))
* **webapp:** add first weave demo ([fdf0b2e](https://github.com/brandonocasey/rom-weaver/commit/fdf0b2e3aa72c461d72a11eba25c6df5cbc16ee5))
* **webapp:** adopt renamed CLI arg wire fields ([3a350b7](https://github.com/brandonocasey/rom-weaver/commit/3a350b77b4e18464d6c13f0d6dedd85df425c59e))
* **webapp:** channel identity + selectable accent themes ([b0b510e](https://github.com/brandonocasey/rom-weaver/commit/b0b510ef486aca5746959e6c9baaefb260509263))
* **webapp:** clarify patch preflight ([10f84eb](https://github.com/brandonocasey/rom-weaver/commit/10f84eb6fbcfacaace9671678e9fd1ffe16f5a2a))
* **webapp:** improve patch selection dialog ([394b180](https://github.com/brandonocasey/rom-weaver/commit/394b180887a0ce48144fac8b43db067e9cb09e5a))
* **webapp:** re-dye the logo per accent and per-channel app icons ([e704e68](https://github.com/brandonocasey/rom-weaver/commit/e704e681fa988ad88fea0856385b7ddc371b8ef1))
* **webapp:** redirect www to the bare apex ([7175fe6](https://github.com/brandonocasey/rom-weaver/commit/7175fe6e0b6428d69c874919a9f1bc78195ad2f9))
* **webapp:** relabel donate link as tip ([c4aa94f](https://github.com/brandonocasey/rom-weaver/commit/c4aa94f836214b7919ec6894c3b322362c172e08))
* **webapp:** replace a patch from an archive ([a9e9049](https://github.com/brandonocasey/rom-weaver/commit/a9e9049cddffc13d3e1fecc638bd18cf503ba2e3))
* **webapp:** show accent colours as swatches, drop the channel URL override ([1aaf26b](https://github.com/brandonocasey/rom-weaver/commit/1aaf26b2d3f4bb19d5dbcbba8176f80cd3892a13))
* **webapp:** virtualize log dialog trace list ([4f34205](https://github.com/brandonocasey/rom-weaver/commit/4f3420583635310348982440bba78414c1c2aac9))
* **webapp:** warn on doubled output extension ([f1bea83](https://github.com/brandonocasey/rom-weaver/commit/f1bea83f8bd210593cac833eb8ad2c810eb394eb))


### Bug Fixes

* **app:** gate bundle entry outputChecks to chain-prefix selections ([567ed81](https://github.com/brandonocasey/rom-weaver/commit/567ed810f4548d3eb21bc5589c362350196b9702))
* **app:** verify no-evidence patches against base ([dd5668a](https://github.com/brandonocasey/rom-weaver/commit/dd5668a0aee7e7a15f819d77a03b33b62b99be2e))
* **browser:** stabilize workflow staging ([eba0510](https://github.com/brandonocasey/rom-weaver/commit/eba0510cb2874f10ddac67079a34f8d2ef8370ed))
* **bundle:** host schema $id on github pages ([e5be829](https://github.com/brandonocasey/rom-weaver/commit/e5be829b90a3ae91f97674f57825eb373ee892a6))
* **bundle:** point schema $id at rom-weaver.com ([4ada54f](https://github.com/brandonocasey/rom-weaver/commit/4ada54f39b3b3a9dd0abaeefc24719d7cf02f3eb))
* **cargo:** make workspace crates publishable ([#24](https://github.com/brandonocasey/rom-weaver/issues/24)) ([1b87942](https://github.com/brandonocasey/rom-weaver/commit/1b87942e00734c0caba0f5b6da79984f59682b27))
* **cargo:** restore xdvdfs dev-dependencies dropped by publish metadata ([8d75a39](https://github.com/brandonocasey/rom-weaver/commit/8d75a39892d2e392576a84d14e3a9338daae10a5))
* **chd:** bound split checksum workers ([2e95883](https://github.com/brandonocasey/rom-weaver/commit/2e9588368f8985bf5909c89b1b85454c88703711))
* **checksum:** corroborate snes copier header detection ([5a12cbe](https://github.com/brandonocasey/rom-weaver/commit/5a12cbe7daa76bb1ea2a4a4b5b495bc15c8a4bee))
* **ci:** drop --offline from third-party license metadata ([535299b](https://github.com/brandonocasey/rom-weaver/commit/535299bd0bff24197574506a729c300f6e7212c0))
* **ci:** let the Rust gate cancel with the run instead of failing ([#60](https://github.com/brandonocasey/rom-weaver/issues/60)) ([437353b](https://github.com/brandonocasey/rom-weaver/commit/437353b61dbe9dd3fa1e9f5feff46a4bc14e62f4))
* **ci:** match cloudflare already-exists error code 8000002 ([a990607](https://github.com/brandonocasey/rom-weaver/commit/a990607822db4ac395773590a6f18d63158b5e3a))
* **ci:** repair the pipeline from toolchain provisioning through e2e ([#13](https://github.com/brandonocasey/rom-weaver/issues/13)) ([670adab](https://github.com/brandonocasey/rom-weaver/commit/670adabbe297fe97050d8b1282df12b4f7dfcf26))
* **ci:** resolve Windows CLI binaries ([354adc7](https://github.com/brandonocasey/rom-weaver/commit/354adc776be41c57883edba2fe5ef10002a0b29d))
* **ci:** unbreak npm ci and the release workflow's pre-checkout gh calls ([#31](https://github.com/brandonocasey/rom-weaver/issues/31)) ([e945c2a](https://github.com/brandonocasey/rom-weaver/commit/e945c2abcb5822f4149720cf617b5e53560d4beb))
* **ci:** use cross-spawn for npm publishing ([cfc1e9b](https://github.com/brandonocasey/rom-weaver/commit/cfc1e9b3d6a0773ff62a6551ddf0236b022ed87d))
* **ci:** use npm.cmd on Windows ([0edab6a](https://github.com/brandonocasey/rom-weaver/commit/0edab6ab1fce39f2c3c59ffbba1906386e078c03))
* **cli:** align smoke and man packaging ([4a1ab01](https://github.com/brandonocasey/rom-weaver/commit/4a1ab0169dca3aea826063e9ada45cbdfebe5726))
* **cli:** migrate remaining wasm payloads, scripts, and expect/assume edges ([4ad7de3](https://github.com/brandonocasey/rom-weaver/commit/4ad7de386a480fc7a50493d83d08a85bf1e5ba19))
* **cli:** reject patch output aliases ([d4cf798](https://github.com/brandonocasey/rom-weaver/commit/d4cf798b6e1d71dc2750cd675af180b7b5e8357d))
* **cli:** silence bundle context warning ([7b53012](https://github.com/brandonocasey/rom-weaver/commit/7b53012a95ffdda842668f0077ad35a34aaf8cc5))
* **cli:** update user-facing strings that named removed flags ([5a9e7e2](https://github.com/brandonocasey/rom-weaver/commit/5a9e7e2bf165fac677934c5dd277093b82111375))
* **config:** exclude vendored rust from fmt gate ([9f38de5](https://github.com/brandonocasey/rom-weaver/commit/9f38de516089297565e78a52af0f02845240fec8))
* **containers:** make extraction transactional ([abf0c6e](https://github.com/brandonocasey/rom-weaver/commit/abf0c6e10c6bd0542935337f512031d654c88ef8))
* **core:** report compression worker panics ([ba2d92d](https://github.com/brandonocasey/rom-weaver/commit/ba2d92d2aab783b2a432735467f19b8daf125238))
* **deps:** restore vendor submodule gitlinks ([6c737be](https://github.com/brandonocasey/rom-weaver/commit/6c737be0f3efe28be79086b9c3f62e8d9d3364f4))
* **docker:** let the CLI image run as any --user ([7d01bec](https://github.com/brandonocasey/rom-weaver/commit/7d01beccef74ae0cf6ca790755fe4b0a9340d4a2))
* **docker:** make the build caches actually cache ([#46](https://github.com/brandonocasey/rom-weaver/issues/46)) ([c0f913b](https://github.com/brandonocasey/rom-weaver/commit/c0f913b129bed0c3be8140d4c3e5b6c69c893795))
* **docker:** set pipefail for piped builder RUNs ([e42bc80](https://github.com/brandonocasey/rom-weaver/commit/e42bc80b1d8e17b51093720956eb7aa051bbef6a))
* **docs:** stop doctoc rewriting non-markdown files ([e3f09b2](https://github.com/brandonocasey/rom-weaver/commit/e3f09b2cf2d12f40c2b337ba923a87280d4ab0be))
* **e2e:** pass inputs with explicit flags ([5c58a6c](https://github.com/brandonocasey/rom-weaver/commit/5c58a6cf1ccee2f8ecb492520f2392a549ff6f4c))
* **gdrom:** harden ISO writer layout ([e4b34cd](https://github.com/brandonocasey/rom-weaver/commit/e4b34cd5843b434fc9efd5c4c38c5ec4211a7572))
* **libarchive:** relay 7z LZMA2 MT progress while a drain waits on a worker ([#61](https://github.com/brandonocasey/rom-weaver/issues/61)) ([2dd0011](https://github.com/brandonocasey/rom-weaver/commit/2dd0011c6f157fb4805f1b85e036dd85e801e8a0))
* **metadata:** normalize author name ([2464b90](https://github.com/brandonocasey/rom-weaver/commit/2464b905a72a68c4a3ff556da1e670c54e54cc8f))
* **nod:** resync vendored fork with upstream, dropping read-on-main ([3b982cf](https://github.com/brandonocasey/rom-weaver/commit/3b982cfbcc0af1148a2b6ef054307a84af9465d4))
* **prototype:** refine narrow layout ([73e3605](https://github.com/brandonocasey/rom-weaver/commit/73e360536cd4955de3fa4f0f3e86688dc25ef9de))
* **pwa:** serialize COEP mode hydration ([2d25aeb](https://github.com/brandonocasey/rom-weaver/commit/2d25aebd81ea60d469977a6bb6b5a7c7a864e238))
* **react:** anchor update banner to measured dock height ([440839a](https://github.com/brandonocasey/rom-weaver/commit/440839a2ee26f58fc458546b73082a26188dbe79))
* **react:** avoid dead iOS save fallback ([aac1aea](https://github.com/brandonocasey/rom-weaver/commit/aac1aea1984dab3fad75db3b1cb944b05283c774))
* **react:** clarify empty workflow motion ([53ba085](https://github.com/brandonocasey/rom-weaver/commit/53ba08501d21535b68de97217510d4a2051039f4))
* **react:** clarify output header mode ([c52cb5d](https://github.com/brandonocasey/rom-weaver/commit/c52cb5d7de3da274117c4903f0a6a541e86c0509))
* **react:** cluster mobile masthead tools, 44px touch targets ([a814786](https://github.com/brandonocasey/rom-weaver/commit/a81478602ae3b1d29f4e95ee1ae163fc6c3de4a0))
* **react:** commit pointer reorders reliably ([c711442](https://github.com/brandonocasey/rom-weaver/commit/c7114429786fe3c1f00584bae55b0e75d020de83))
* **react:** drop empty patch options drawers outside bundle-edit mode ([cebc6a4](https://github.com/brandonocasey/rom-weaver/commit/cebc6a43b0324f394f5dcd56a8f5e00b98d4077e))
* **react:** fall back to a generic drop-input label ([fac1399](https://github.com/brandonocasey/rom-weaver/commit/fac13992d0022102b0a54e2dbbe80cec063027d1))
* **react:** fit label and hash on one line at 300px ([bca426c](https://github.com/brandonocasey/rom-weaver/commit/bca426cb3b07e9b4160ed7f9e9b9efd3211cd6fd))
* **react:** flatten hero drop-zone crossfade on tab switch ([b2f4785](https://github.com/brandonocasey/rom-weaver/commit/b2f4785b68aa0e77826caeca5b1346a65b56ed82))
* **react:** gate nested chd split ([67db530](https://github.com/brandonocasey/rom-weaver/commit/67db530ba006c8d931658da41c91ef5dad34f1c5))
* **react:** harden runner lifecycle ([e66bddc](https://github.com/brandonocasey/rom-weaver/commit/e66bddc78c03fd8a9a5a6792fa1ad6fdaf21539f))
* **react:** header pin on the meta line, themed check add/remove, edits re-verify ([4dd65fc](https://github.com/brandonocasey/rom-weaver/commit/4dd65fcab94cf0645118f2f01fd9a674f05e0c91))
* **react:** hide internal operations scratch dir from surfaced paths ([b6621b8](https://github.com/brandonocasey/rom-weaver/commit/b6621b8a579727aba89497757c360f29020ac2f1))
* **react:** hold long hashes to one line ([c0578f8](https://github.com/brandonocasey/rom-weaver/commit/c0578f8ea5fc7d14a230257aa908ff9cbca8ef52))
* **react:** inset checks chip and hint from frame ([163d786](https://github.com/brandonocasey/rom-weaver/commit/163d786eb936626dd8c504f10685221303ce2f02))
* **react:** integrate tools input hero ([473ccc6](https://github.com/brandonocasey/rom-weaver/commit/473ccc67e3da03d0a921699c81c0904eae6b0ee5))
* **react:** isolate ios wasm workers ([46538f4](https://github.com/brandonocasey/rom-weaver/commit/46538f41eb4da37e22ed84e031e3491f414daf32))
* **react:** isolate runtime output lifetimes ([3b8faae](https://github.com/brandonocasey/rom-weaver/commit/3b8faaed3556aeaf98bf4cb1f98fd38c94b413b0))
* **react:** keep help popovers visible ([3293019](https://github.com/brandonocasey/rom-weaver/commit/329301905af585f045edcd8d548d9bb26766ffba))
* **react:** keep mobile update toast in flow ([652ed93](https://github.com/brandonocasey/rom-weaver/commit/652ed93d4eee72fabb732dcb2e37b0f605232fc5))
* **react:** keep staged patch names visible ([4edde8f](https://github.com/brandonocasey/rom-weaver/commit/4edde8fd7dda169b2340fb7288f5bd5b8ac53858))
* **react:** label bundle action format ([961c9db](https://github.com/brandonocasey/rom-weaver/commit/961c9db1a81256ef5bf6ecfefbcb90835cf48a88))
* **react:** ladder down configured shared-memory max ([78477c1](https://github.com/brandonocasey/rom-weaver/commit/78477c18c3c36fd6f6f88a3cf7e28707858db0b7))
* **react:** limit quota error context ([25acbc0](https://github.com/brandonocasey/rom-weaver/commit/25acbc032af3d979a32956b3caf90bb73050ee4a))
* **react:** make mobile footer full width ([203eeec](https://github.com/brandonocasey/rom-weaver/commit/203eeecd0031102f5342933c82cd8a13b1a35b5e))
* **react:** match paired BYTES check seam to row edges ([6dd6904](https://github.com/brandonocasey/rom-weaver/commit/6dd690436e028f601fd675998b66bfe2e7c2e995))
* **react:** meet WCAG 2.2 target-size + contrast in patch UI ([366ced3](https://github.com/brandonocasey/rom-weaver/commit/366ced3b8a8e1e8167504bd5d6ac16c89eb0fb89))
* **react:** move mobile nav to masthead ([cf21be1](https://github.com/brandonocasey/rom-weaver/commit/cf21be1b6979e6267786b6998505b9d4d07b7f7e))
* **react:** move Select all toolbar to bottom of patch-select modal ([07c52f3](https://github.com/brandonocasey/rom-weaver/commit/07c52f3f9055c27f72319ac7f1d140892448f367))
* **react:** own OPFS-backed source lifetimes ([51ad4f5](https://github.com/brandonocasey/rom-weaver/commit/51ad4f55a76851f8884e262833cc54d164ed2959))
* **react:** pair short expected-rom check rows like the resolved card ([bfa7f40](https://github.com/brandonocasey/rom-weaver/commit/bfa7f4099520add533c51f348a2096274de2f6a2))
* **react:** polish pinned output step and output-name alignment ([a7d3267](https://github.com/brandonocasey/rom-weaver/commit/a7d326752b9201ec1d469a021432a27ddca98535))
* **react:** preserve staged source identity ([7861299](https://github.com/brandonocasey/rom-weaver/commit/7861299a2a4b3e6029fabdc55d3f33a95cc8737a))
* **react:** prevent mobile footer overflow ([bcc74f7](https://github.com/brandonocasey/rom-weaver/commit/bcc74f7dfba05170c90efe70644988ef2292ba75))
* **react:** reconcile strict lint rebase ([367ae8b](https://github.com/brandonocasey/rom-weaver/commit/367ae8ba6de1ce99708862fc1550f06d4bb2c2d2))
* **react:** recover dropped files without directory entries ([e4613d8](https://github.com/brandonocasey/rom-weaver/commit/e4613d85c09a9a1485e9ed35b9158a3a4ba46840))
* **react:** rename output for enabled patches ([467f96e](https://github.com/brandonocasey/rom-weaver/commit/467f96e9a39c6a6adb06a6683d75f34f4063e2ec))
* **react:** report active extraction time ([99d5400](https://github.com/brandonocasey/rom-weaver/commit/99d5400ef31fe18e96f7aa7106803082983e7c76))
* **react:** reveal workflows during staging ([5fe2e4a](https://github.com/brandonocasey/rom-weaver/commit/5fe2e4acbc7ca28c2c824afbfc6cb28e82c14da9))
* **react:** satisfy biome defaults ([73c916b](https://github.com/brandonocasey/rom-weaver/commit/73c916b7f6eea0575012193441cbec912ad0e2c9))
* **react:** satisfy strict lint checks ([b0fb057](https://github.com/brandonocasey/rom-weaver/commit/b0fb05736c8f3dd54d76653013796207b6aa6fcc))
* **react:** serialize apply drop routing ([1f4f008](https://github.com/brandonocasey/rom-weaver/commit/1f4f008970ea9e3959e2e8d13fe9bdce2711bf73))
* **react:** share the url hash between the tab router and bundle-edit mode ([881462e](https://github.com/brandonocasey/rom-weaver/commit/881462e9b52e1b34c5f00c80020b012311926d71))
* **react:** sharpen weave hero copy to decompressed-rom + download framing ([0c5df9e](https://github.com/brandonocasey/rom-weaver/commit/0c5df9e547a553f78fa2fca52866e1622b302b17))
* **react:** shorten build version display ([baac954](https://github.com/brandonocasey/rom-weaver/commit/baac954c707ccaba15858e290128fbd1813d0b85))
* **react:** show extract chain for bundle inputs ([29297e8](https://github.com/brandonocasey/rom-weaver/commit/29297e874c2872a090802fdbd3fbff9cb021af77))
* **react:** stabilize browser input staging ([089c81c](https://github.com/brandonocasey/rom-weaver/commit/089c81ce711bba20792769dacce05ae10af7992d))
* **react:** stop ios lag and view-transition flicker ([5b5b6fb](https://github.com/brandonocasey/rom-weaver/commit/5b5b6fbb2c2342b5c8899d6d69c042c03989293a))
* **react:** stop wiping shared OPFS storage ([2dcad83](https://github.com/brandonocasey/rom-weaver/commit/2dcad8380475765b34de6e4d2729595a6fb15bd5))
* **react:** strip operations scratch dir from patch selection breadcrumbs ([d0f024e](https://github.com/brandonocasey/rom-weaver/commit/d0f024e49bb903b3dd50da3c55ba073dc5713aab))
* **react:** unify check-value sizing, hold one line at 300px ([62afeff](https://github.com/brandonocasey/rom-weaver/commit/62afeff800e2ea7f9d6693e68709fd9cc990dbda))
* **react:** unify form control text size on ios ([a78e69e](https://github.com/brandonocasey/rom-weaver/commit/a78e69e72c86823ca4b3cc44cd2ed804140ce3db))
* **react:** update project links ([1b0c597](https://github.com/brandonocasey/rom-weaver/commit/1b0c5978876e3a25f4568d2a6f934efbb27abea2))
* **react:** use server.ws for vite hmr options ([3a4d11b](https://github.com/brandonocasey/rom-weaver/commit/3a4d11b6f99e294848a59169fe663b83c1f2f8a5))
* **react:** widen single patch card ([34233f0](https://github.com/brandonocasey/rom-weaver/commit/34233f03cbf396320232188b143ed358d2594dad))
* **release:** aggregate prerelease changelogs ([#22](https://github.com/brandonocasey/rom-weaver/issues/22)) ([421618f](https://github.com/brandonocasey/rom-weaver/commit/421618f8df984ce87baf8f3d46c47a0bf1947821))
* **release:** keep prereleases off latest for npm and docker ([651c1ac](https://github.com/brandonocasey/rom-weaver/commit/651c1ac78c066a4f9607eef7891dcd6dc073a35d))
* **release:** name the prerelease channel beta everywhere ([401c105](https://github.com/brandonocasey/rom-weaver/commit/401c105312c80b75180cc7b3f51952cb5ac951e3))
* resolve open CodeQL security alerts ([#29](https://github.com/brandonocasey/rom-weaver/issues/29)) ([43f49fd](https://github.com/brandonocasey/rom-weaver/commit/43f49fde351149c8f201f426754717c2152dadbf))
* **rust:** remove lint suppression debt ([6064640](https://github.com/brandonocasey/rom-weaver/commit/6064640cc3e216bca51a28323b3c6de5ba62d733))
* **vendor:** repair vendored test targets exposed by workspace membership ([12c6b91](https://github.com/brandonocasey/rom-weaver/commit/12c6b91f1d06f4582b8cc22c5f5bba9d64046ec3))
* **wasm:** add multi-select host import ([c624824](https://github.com/brandonocasey/rom-weaver/commit/c6248245b4d3a065c5ec17f7215efdefaba7a1c9))
* **webapp:** align log header controls ([6e5ae23](https://github.com/brandonocasey/rom-weaver/commit/6e5ae2350be5e9d7f2bd17edc2d99647227d93ac))
* **webapp:** cancel pending-drop timers on unmount ([#49](https://github.com/brandonocasey/rom-weaver/issues/49)) ([aba587d](https://github.com/brandonocasey/rom-weaver/commit/aba587d0e1541d8da5722740ecfa4d37748a31fa))
* **webapp:** compress the generated service worker ([abfb014](https://github.com/brandonocasey/rom-weaver/commit/abfb0149084d68d565201509b8471e864236065d))
* **webapp:** derive nested thread worker URL from the worker's own script ([#30](https://github.com/brandonocasey/rom-weaver/issues/30)) ([e04e8fd](https://github.com/brandonocasey/rom-weaver/commit/e04e8fd2e6ebc1e2d9c1dea36b73c7a22bbe1d55))
* **webapp:** drop CNAME from the static asset copy list ([3e0ab2e](https://github.com/brandonocasey/rom-weaver/commit/3e0ab2e75bd92022998f8d42f542b949bccc0d60))
* **webapp:** emit gzip siblings alongside brotli ([5fd2e07](https://github.com/brandonocasey/rom-weaver/commit/5fd2e07db1e33800614429de6193c9e6e3e716b9))
* **webapp:** group discs during staging ([c583163](https://github.com/brandonocasey/rom-weaver/commit/c583163a89d7a051984e43052ecd0edc3289d6f5))
* **webapp:** keep chained patch verdicts through readiness ([0825c43](https://github.com/brandonocasey/rom-weaver/commit/0825c43e835bba48b272e2781238a19560be997f))
* **webapp:** keep log actions right aligned ([5b80433](https://github.com/brandonocasey/rom-weaver/commit/5b80433ea55d64316c4e038f5dad67628f30e552))
* **webapp:** keep progress cancel off the bar on phones ([334e703](https://github.com/brandonocasey/rom-weaver/commit/334e7033d532c8253b8fa9df16a66ca206f7c891))
* **webapp:** move disc checksum timing ([3a957ad](https://github.com/brandonocasey/rom-weaver/commit/3a957adf6fe5d19952513ba8ec2cff793b988da4))
* **webapp:** patch brace-expansion DoS advisories ([e7be870](https://github.com/brandonocasey/rom-weaver/commit/e7be87020f941bf6379502b0d2ddb2879517bf9d))
* **webapp:** preserve patchless output extension ([82ddaf9](https://github.com/brandonocasey/rom-weaver/commit/82ddaf92fbb769a8c506b7356257b8a792224e74))
* **webapp:** preserve staging fallbacks ([37c7847](https://github.com/brandonocasey/rom-weaver/commit/37c7847b7fd7abccfd1b114c0fd7afe8436dd3ae))
* **webapp:** prevent duplicate validation ([c2d4326](https://github.com/brandonocasey/rom-weaver/commit/c2d43264cf857a7508d90591fe96100546b8e875))
* **webapp:** regenerate first-weave sample at bundle v1 ([f7948b0](https://github.com/brandonocasey/rom-weaver/commit/f7948b009bacb08d71bac841db5138e6b82d5549))
* **webapp:** restore Create tab label ([1219dbe](https://github.com/brandonocasey/rom-weaver/commit/1219dbe39a73298e423cbc7b44c6817881824985))
* **webapp:** retire stale download when new files are dropped ([bc83d2f](https://github.com/brandonocasey/rom-weaver/commit/bc83d2fe63ce13051140398587793e4ea92e1eb7))
* **webapp:** retry OPFS removal while a handle is closing ([59644dc](https://github.com/brandonocasey/rom-weaver/commit/59644dc2d657fc6c290845866ebfb2cd453d9060))
* **webapp:** settle bundle verification ([fa57fa9](https://github.com/brandonocasey/rom-weaver/commit/fa57fa98cdda27c1bb8ac46be270039f78bb167c))
* **webapp:** show extracted files in drawer ([5b41a02](https://github.com/brandonocasey/rom-weaver/commit/5b41a0289724554903e22f31f16a115e8a3b551d))
* **webapp:** stack create sources and seat the swap hinge ([b5788ca](https://github.com/brandonocasey/rom-weaver/commit/b5788cad01d2d054873ee188afb08ee69a7049df))
* **webapp:** trace page-wide file drops ([8c68498](https://github.com/brandonocasey/rom-weaver/commit/8c68498a8450f393457121fa7a46e72b0ed15370))


### Performance Improvements

* **app:** batch independent patch validation into one wasm call ([c5a7063](https://github.com/brandonocasey/rom-weaver/commit/c5a7063a354a5876aa774cc34832ea1dd2ad46c1))
* **app:** skip container probe cascade for identified patch entries ([da5bd83](https://github.com/brandonocasey/rom-weaver/commit/da5bd8333f0fc65fa4c3f9cb280ee012de5a4c4c))
* **ci:** cache nightly wasm artifact ([3d8c290](https://github.com/brandonocasey/rom-weaver/commit/3d8c2900a632608bfb334fccddedaecacc682300))
* **ci:** shorten required workflow path ([7512274](https://github.com/brandonocasey/rom-weaver/commit/7512274f7805089d23610b960a3b12b608854854))
* **ci:** split macOS and webapp jobs off the critical path ([#62](https://github.com/brandonocasey/rom-weaver/issues/62)) ([ff4fa53](https://github.com/brandonocasey/rom-weaver/commit/ff4fa5338922a4924156623dacb920fd65d13a31))
* **core:** cache shared file blocks ([734df40](https://github.com/brandonocasey/rom-weaver/commit/734df40a1406f942aece88f006e56151b59e3054))
* **react:** defer mobile runner eviction until work drains ([d60f4ac](https://github.com/brandonocasey/rom-weaver/commit/d60f4ac2b2b05afc8bffce9686e8e05996e125c0))
* **react:** release idle warmup runner ([d143018](https://github.com/brandonocasey/rom-weaver/commit/d1430186d070fd25ab2e91bb12c6b0b4a5a169b5))
* **react:** reuse warm wasm runner for light ops on apple mobile ([98f6dc8](https://github.com/brandonocasey/rom-weaver/commit/98f6dc8b0b0bb1314693499bf31007731ea154a2))
* **react:** skip deep validation for disabled patches ([48f8607](https://github.com/brandonocasey/rom-weaver/commit/48f86070c59b7219f2e4a5c1d1e14a8e8ad6db1a))
* **release:** reuse native build artifacts ([c5e5836](https://github.com/brandonocasey/rom-weaver/commit/c5e58367dcb0c0f6865f00d1a8d0958dd24c6d40))
* **release:** reuse tested wasm artifact ([524ec78](https://github.com/brandonocasey/rom-weaver/commit/524ec78209425711a821674e56af32f2c259882a))
* **webapp:** re-stage only the swapped patch on replace ([1b8f550](https://github.com/brandonocasey/rom-weaver/commit/1b8f5502151315c1aa5599d6de4e215c5cab5641))
* **webapp:** reduce first-drop latency ([a36b5b3](https://github.com/brandonocasey/rom-weaver/commit/a36b5b383512622efd5e15c769834053aa4264a1))


### Reverts

* **ci:** drop the Windows Rust toolchain cache ([#56](https://github.com/brandonocasey/rom-weaver/issues/56)) ([#58](https://github.com/brandonocasey/rom-weaver/issues/58)) ([9cc557a](https://github.com/brandonocasey/rom-weaver/commit/9cc557a49036cd3c72d5f475ed788e880012be94))
* **nod:** remove split codec gates ([2490c37](https://github.com/brandonocasey/rom-weaver/commit/2490c3721b781bf1c9ebfc38d47a7863ee14b388))
* **react:** drop pinned mobile output step ([ffa5371](https://github.com/brandonocasey/rom-weaver/commit/ffa53717eeaa4e3092c0c14fa54763ee21267a5d))


### Documentation

* **readme:** mark 0.6.3 first public release ([58a3351](https://github.com/brandonocasey/rom-weaver/commit/58a3351d4824ef3b81afddc45a9c2e7f192158e3))
* **readme:** mark 0.6.4 first public release ([09c29a5](https://github.com/brandonocasey/rom-weaver/commit/09c29a5ddabb13ff590edfd6ad379b8588d9fa55))


### Code Refactoring

* **cli:** unify arg structs, filter enum, expect/assume tokens ([f2ccf9e](https://github.com/brandonocasey/rom-weaver/commit/f2ccf9e55472715f593f1fe6e6b66b1c588dedbc))
* **webapp:** rename workerThreads to threads ([443604f](https://github.com/brandonocasey/rom-weaver/commit/443604fe8f1cb98a3ac68c154955464e089c42e4))


### Continuous Integration

* **release:** build releases as drafts so immutability works ([#44](https://github.com/brandonocasey/rom-weaver/issues/44)) ([30478f6](https://github.com/brandonocasey/rom-weaver/commit/30478f60e397c703f560514f4f4e0a70f04a3f76))

## [0.6.3](https://github.com/brandonocasey/rom-weaver/compare/v0.6.2...v0.6.3) (2026-07-22)


### ⚠ BREAKING CHANGES

* **bundle:** reset bundle format to v1
* **cli:** unify arg structs, filter enum, expect/assume tokens
* **webapp:** the React form components' workerThreads prop is now threads.
* rename manifests to bundles

### Features

* **app:** basis-aware chain verification at apply time ([c50fc06](https://github.com/brandonocasey/rom-weaver/commit/c50fc06de47821cee388080a522b3de9c972c1fb))
* **app:** detect bundles by content not filename ([fda5e2f](https://github.com/brandonocasey/rom-weaver/commit/fda5e2f4f728ceea4df1db1098f0490cc4194e35))
* **app:** per-patch basis field in the bundle schema (v2) ([18ac390](https://github.com/brandonocasey/rom-weaver/commit/18ac390b444d91242808af44c2473d41160c7a68))
* **app:** verification planner + patch-validate --plan ([c53d073](https://github.com/brandonocasey/rom-weaver/commit/c53d073ca02f8111d5d925ddbe32df4b4abae8f0))
* **bundle:** preserve metadata on replacement ([a69cf5e](https://github.com/brandonocasey/rom-weaver/commit/a69cf5e97676568e859a862b82c24fafb2ca072f))
* **bundle:** reset bundle format to v1 ([91abe6f](https://github.com/brandonocasey/rom-weaver/commit/91abe6fcca8e424dbc833abcabece54bae19c6f9))
* **cargo:** publish workspace crates ([92135f9](https://github.com/brandonocasey/rom-weaver/commit/92135f9a9da456038eb026e591fe3b042b8a1018))
* **ci:** add pull request preview deployments ([5386f6f](https://github.com/brandonocasey/rom-weaver/commit/5386f6fdf16163de06e48542b051a7e675bcf63f))
* **ci:** cascade webapp deploys down the channel ladder ([521e696](https://github.com/brandonocasey/rom-weaver/commit/521e6960d272efb89bc8d4dbc967885af115e67b))
* **cli:** accept '-' stdin input for checksum and probe ([aedb4cc](https://github.com/brandonocasey/rom-weaver/commit/aedb4ccd78ebafb6053651b085e314d62e44a013))
* **cli:** add --color/--no-color, completions, unify entry ([b88bfba](https://github.com/brandonocasey/rom-weaver/commit/b88bfba5298f3e53e352887b516b3bf3c3f5f583))
* **cli:** add configurable log levels ([13a7775](https://github.com/brandonocasey/rom-weaver/commit/13a77754bfb02fbb621752bfaa1aac2ae3e06950))
* **cli:** add dependency trace flag ([a98891f](https://github.com/brandonocasey/rom-weaver/commit/a98891ffa5f0d32943267c8cb42bc5a94fdc8d50))
* **cli:** add prebuilt install methods ([23a2197](https://github.com/brandonocasey/rom-weaver/commit/23a2197ed6b848d85e1bfec3cf3cda96fcf62c17))
* **cli:** add weave alias for patch apply ([4653c0e](https://github.com/brandonocasey/rom-weaver/commit/4653c0e02102b94830bade3ec515b1529d12d9d4))
* **cli:** preflight input and output access ([f757fd9](https://github.com/brandonocasey/rom-weaver/commit/f757fd9bbd8780f1353af1b4232b4f35ecb3ea96))
* **cli:** publish native npm packages ([18544a2](https://github.com/brandonocasey/rom-weaver/commit/18544a27b36306b21a74711c4ab5f40c1d30e204))
* **cli:** unify bundle with apply + schema authoring ([6c088a0](https://github.com/brandonocasey/rom-weaver/commit/6c088a06e64c3a0f5aca53bc4e2dca91292c8339))
* **core:** granular patch check scopes ([636c796](https://github.com/brandonocasey/rom-weaver/commit/636c796e6f9828d2b68c1e92f58c1baa9aa9ba7a))
* **core:** name the path an i/o failure blames ([f442b29](https://github.com/brandonocasey/rom-weaver/commit/f442b29708d9271d4997bb29e7d2c49e4a875317))
* **docker:** publish major series tag from 1.0.0 on ([1bed0f0](https://github.com/brandonocasey/rom-weaver/commit/1bed0f02a7323f335ef9152338b4c5a499f4b309))
* **manifest:** reuse staged export sources ([4836b8d](https://github.com/brandonocasey/rom-weaver/commit/4836b8d08b8ab717c6c7a5c9ed35461d24c4bfa4))
* **patch:** add editable patch version/author metadata ([a3598e2](https://github.com/brandonocasey/rom-weaver/commit/a3598e23286d093801adb3b34bb47a6e67172c49))
* **patch:** add format-aware preflight ([57c56ba](https://github.com/brandonocasey/rom-weaver/commit/57c56ba5e31b8863e30f4369da4ecb19352d0322))
* **patches:** add typed Solid metadata ([a6bfa29](https://github.com/brandonocasey/rom-weaver/commit/a6bfa29b5c20d23a8acadf2ad33b1440c9e23d97))
* **patches:** auto-detect N64 byte order ([0dc3afd](https://github.com/brandonocasey/rom-weaver/commit/0dc3afdbf735a4926513c1e898d9de9084e78a37))
* **patches:** report normalized whole-file endpoint metadata ([ce4bf9f](https://github.com/brandonocasey/rom-weaver/commit/ce4bf9fc5a0f3a7a4306d758213e7a8e7e7ca4bc))
* **prototype:** add ROM edge cases ([f70e9dc](https://github.com/brandonocasey/rom-weaver/commit/f70e9dcb6fb9ed03d518e4a84fb1ad13d49a5896))
* **prototype:** explore patch layout ([f883ddf](https://github.com/brandonocasey/rom-weaver/commit/f883ddfef47838355a62d242e847afa649e34bfe))
* **react:** add guarded page reset ([889c217](https://github.com/brandonocasey/rom-weaver/commit/889c21741c43bf6067038e90ebeac39e4d0d7337))
* **react:** add host OPFS ingest ([1576031](https://github.com/brandonocasey/rom-weaver/commit/1576031c42fba1ef0747f87b09f9349657fc9281))
* **react:** add license attribution to settings dialog ([c028a0b](https://github.com/brandonocasey/rom-weaver/commit/c028a0b6454b213bc4ee59cfba0f651a4c6efccf))
* **react:** add mobile-forward webapp ([f75cbc6](https://github.com/brandonocasey/rom-weaver/commit/f75cbc6b3ca3d649dc91428a51a6d3baa864b6e0))
* **react:** add ppf undo tools workflow ([83c2691](https://github.com/brandonocasey/rom-weaver/commit/83c269171177c88b38e5614dd9686e960405f2c8))
* **react:** animate input identification ([b52a3b4](https://github.com/brandonocasey/rom-weaver/commit/b52a3b499f76ef7fdea181f84bab055268bb99de))
* **react:** author basis select + basis frozen into bundle exports ([d910b63](https://github.com/brandonocasey/rom-weaver/commit/d910b63195deb48833d8cb955cd5eb65c3240a62))
* **react:** bundle-edit mode gates authoring behind an explicit editor ([78dbf07](https://github.com/brandonocasey/rom-weaver/commit/78dbf07c3c0751c0ef879bbb5f3105c05b7b3b47))
* **react:** bytes field in patch verification and slotted expected-rom look ([c13a95c](https://github.com/brandonocasey/rom-weaver/commit/c13a95c9241b872349dae7765acefe8ffc80c8db))
* **react:** chain verdict chips + one-click order fix ([eb5e0e0](https://github.com/brandonocasey/rom-weaver/commit/eb5e0e08d7f3c7413037221d6c82428985aaeb85))
* **react:** content-probe non-canonical bundle json on drop ([19c3b79](https://github.com/brandonocasey/rom-weaver/commit/19c3b7913580881d8af1389137c7e5845e2d8849))
* **react:** edit patch name and description inline on the card in bundle-edit mode ([e3983e8](https://github.com/brandonocasey/rom-weaver/commit/e3983e8325f4c09463efff0d1907342130e58b73))
* **react:** empty-state landing hero ([e78d66a](https://github.com/brandonocasey/rom-weaver/commit/e78d66a80de792c3e0e38c7cbcd435de51b5dbff))
* **react:** fell-line drop-zone hero ([0099b8b](https://github.com/brandonocasey/rom-weaver/commit/0099b8bf3bc87613e84362b34f4b5170dc5149cd))
* **react:** fluid rhythm tokens across viewports ([8292eba](https://github.com/brandonocasey/rom-weaver/commit/8292eba841251a9cc7010191018172d9f8a6b8b5))
* **react:** format-aware bundle export action label ([a8ec95a](https://github.com/brandonocasey/rom-weaver/commit/a8ec95a6ae9fc588d5ee6727bac59d41a6202432))
* **react:** gate beta workflow navigation ([d9a181a](https://github.com/brandonocasey/rom-weaver/commit/d9a181a866427920fe483e221fa230a0f31ae70e))
* **react:** improve patch reorder controls ([017affa](https://github.com/brandonocasey/rom-weaver/commit/017affa71006314052a5e566ebba6af8410a8cd4))
* **react:** label apply timing and manifest export progress ([bbe8adc](https://github.com/brandonocasey/rom-weaver/commit/bbe8adc684ecaf39f37fc3dc207709710fc02eff))
* **react:** localize chain verification chrome + disc-track actuals fix ([3a92e34](https://github.com/brandonocasey/rom-weaver/commit/3a92e3461e1a62f10d7bda5c28b17e824ec99256))
* **react:** log startup config ([aca0ac5](https://github.com/brandonocasey/rom-weaver/commit/aca0ac55aa4d3a94909f47be81333094ec118392))
* **react:** make manifest export opt-in ([9b3fa3a](https://github.com/brandonocasey/rom-weaver/commit/9b3fa3a4b5dd5e98d84981ea77a13237758ff435))
* **react:** make manifest exports re-downloadable ([0ca013f](https://github.com/brandonocasey/rom-weaver/commit/0ca013fd6525a8769b2a475a89119a509f495799))
* **react:** mark rom rows from the chain-input patch's own checks ([a440db1](https://github.com/brandonocasey/rom-weaver/commit/a440db1914d2bb73b2d211af3461a5aca69b8346))
* **react:** masthead tool labels on wide screens ([637048d](https://github.com/brandonocasey/rom-weaver/commit/637048d32fb523f5e47b9a88b6a4af45f02a8cb3))
* **react:** morph hero into add-row on bench fill ([dfbcf33](https://github.com/brandonocasey/rom-weaver/commit/dfbcf3314272e614f9aefc2e5de11f759ebcc713))
* **react:** move patch card actions into a three-dot menu ([241b069](https://github.com/brandonocasey/rom-weaver/commit/241b06929127a7855819d770eabda69415fd1daf))
* **react:** patch card name, description, and extract polish ([221a7a7](https://github.com/brandonocasey/rom-weaver/commit/221a7a71590c2c925cf64bde606f657a87cdf67a))
* **react:** pin output step and slim dock on mobile ([143ac41](https://github.com/brandonocasey/rom-weaver/commit/143ac412b9ce205a56dd17db87aa28541f0ef11d))
* **react:** plan-driven output verification line ([33fc898](https://github.com/brandonocasey/rom-weaver/commit/33fc89824091ed6764830be1b5937de03fffa979))
* **react:** plan-fed ROM Expected group + base-conflict notice ([e03b363](https://github.com/brandonocasey/rom-weaver/commit/e03b363771a3c8decc568e38d1142ac01b8273f7))
* **react:** plan-mode chain validation ([0ec8365](https://github.com/brandonocasey/rom-weaver/commit/0ec8365b27ea237e8d0ab00607353195ff94bca0))
* **react:** refine responsive apply workflow ([92fd5b3](https://github.com/brandonocasey/rom-weaver/commit/92fd5b3b8840870a3d6be9ff86fef6c136e08e45))
* **react:** remove report-issue button from log dialog ([2a6630d](https://github.com/brandonocasey/rom-weaver/commit/2a6630d1f49819fdd07ce311a53193aaf343b36e))
* **react:** rename apply workflow to weave ([bd22716](https://github.com/brandonocasey/rom-weaver/commit/bd22716bfa6c9a5cb486cd633d72c83c2a39d8af))
* **react:** rename the apply tab to weave with bundle-forward hero copy ([24aa367](https://github.com/brandonocasey/rom-weaver/commit/24aa36780dea3f2f204661410f869b4fc7f06d30))
* **react:** show bundle package as apply options readout ([e24b0a3](https://github.com/brandonocasey/rom-weaver/commit/e24b0a3094ad1cc7d4400313ffbf5b1ebf95b810))
* **react:** show bundle package dropdown in output options synced to settings ([0a5a25b](https://github.com/brandonocasey/rom-weaver/commit/0a5a25b5672cc97a8df60cf4c95badf242880351))
* **react:** show card-like ghost steps on desktop ([0f3aef9](https://github.com/brandonocasey/rom-weaver/commit/0f3aef9a748e9920c404b8f6b8b3f1726cff3ea7))
* **react:** streamline input hero ([68aa4be](https://github.com/brandonocasey/rom-weaver/commit/68aa4bea3850976d78381bcd9d1d1fa5bc1ec5e1))
* **react:** structured fault well for failed patch validation ([b91e3ce](https://github.com/brandonocasey/rom-weaver/commit/b91e3ce8f9286e5b43c3cc89662364e8febcc780))
* **react:** two-column wide-bench layout ([c3db8cb](https://github.com/brandonocasey/rom-weaver/commit/c3db8cb89c1e140512fc1a1ea7c8be71a67fa5f7))
* **react:** unify header chrome and drop footer ([108abbb](https://github.com/brandonocasey/rom-weaver/commit/108abbb1c8545bd729143e68c000a0ecdcfd19ee))
* **react:** unify patch checks into one editable drawer, drop bundle-author mode ([00fa1fa](https://github.com/brandonocasey/rom-weaver/commit/00fa1fa4b28dd688556c1a5913ccc9b3643b1bc9))
* **react:** unify patch meta control slot ([05dd16b](https://github.com/brandonocasey/rom-weaver/commit/05dd16bdc012af797d8a455989e679f603f4db50))
* **react:** verify entered patch checks against the ROM ([53699a8](https://github.com/brandonocasey/rom-weaver/commit/53699a8150bd50b00142cc51c9ff5479e3af1eab))
* rename manifests to bundles ([d77b897](https://github.com/brandonocasey/rom-weaver/commit/d77b8971097f3fe74c76689283db206157e5887e))
* **wasm:** forward configurable log levels ([8dc45c2](https://github.com/brandonocasey/rom-weaver/commit/8dc45c223b8718b6c73e4a58cf6238ff4a8c1c10))
* **wasm:** raise linear memory ceiling to 4gib ([2ada45c](https://github.com/brandonocasey/rom-weaver/commit/2ada45c51a9111275dcbbc6327dfe7ec71c51c5c))
* **webapp:** add create sample assets ([#63](https://github.com/brandonocasey/rom-weaver/issues/63)) ([5843528](https://github.com/brandonocasey/rom-weaver/commit/5843528b840ae0eeb136c45dd3a2213ab1726608))
* **webapp:** add first weave demo ([fdf0b2e](https://github.com/brandonocasey/rom-weaver/commit/fdf0b2e3aa72c461d72a11eba25c6df5cbc16ee5))
* **webapp:** adopt renamed CLI arg wire fields ([3a350b7](https://github.com/brandonocasey/rom-weaver/commit/3a350b77b4e18464d6c13f0d6dedd85df425c59e))
* **webapp:** channel identity + selectable accent themes ([b0b510e](https://github.com/brandonocasey/rom-weaver/commit/b0b510ef486aca5746959e6c9baaefb260509263))
* **webapp:** clarify patch preflight ([10f84eb](https://github.com/brandonocasey/rom-weaver/commit/10f84eb6fbcfacaace9671678e9fd1ffe16f5a2a))
* **webapp:** improve patch selection dialog ([394b180](https://github.com/brandonocasey/rom-weaver/commit/394b180887a0ce48144fac8b43db067e9cb09e5a))
* **webapp:** re-dye the logo per accent and per-channel app icons ([e704e68](https://github.com/brandonocasey/rom-weaver/commit/e704e681fa988ad88fea0856385b7ddc371b8ef1))
* **webapp:** redirect www to the bare apex ([7175fe6](https://github.com/brandonocasey/rom-weaver/commit/7175fe6e0b6428d69c874919a9f1bc78195ad2f9))
* **webapp:** relabel donate link as tip ([c4aa94f](https://github.com/brandonocasey/rom-weaver/commit/c4aa94f836214b7919ec6894c3b322362c172e08))
* **webapp:** replace a patch from an archive ([a9e9049](https://github.com/brandonocasey/rom-weaver/commit/a9e9049cddffc13d3e1fecc638bd18cf503ba2e3))
* **webapp:** show accent colours as swatches, drop the channel URL override ([1aaf26b](https://github.com/brandonocasey/rom-weaver/commit/1aaf26b2d3f4bb19d5dbcbba8176f80cd3892a13))
* **webapp:** virtualize log dialog trace list ([4f34205](https://github.com/brandonocasey/rom-weaver/commit/4f3420583635310348982440bba78414c1c2aac9))
* **webapp:** warn on doubled output extension ([f1bea83](https://github.com/brandonocasey/rom-weaver/commit/f1bea83f8bd210593cac833eb8ad2c810eb394eb))


### Bug Fixes

* **app:** gate bundle entry outputChecks to chain-prefix selections ([567ed81](https://github.com/brandonocasey/rom-weaver/commit/567ed810f4548d3eb21bc5589c362350196b9702))
* **app:** verify no-evidence patches against base ([dd5668a](https://github.com/brandonocasey/rom-weaver/commit/dd5668a0aee7e7a15f819d77a03b33b62b99be2e))
* **browser:** stabilize workflow staging ([eba0510](https://github.com/brandonocasey/rom-weaver/commit/eba0510cb2874f10ddac67079a34f8d2ef8370ed))
* **bundle:** host schema $id on github pages ([e5be829](https://github.com/brandonocasey/rom-weaver/commit/e5be829b90a3ae91f97674f57825eb373ee892a6))
* **bundle:** point schema $id at rom-weaver.com ([4ada54f](https://github.com/brandonocasey/rom-weaver/commit/4ada54f39b3b3a9dd0abaeefc24719d7cf02f3eb))
* **cargo:** make workspace crates publishable ([#24](https://github.com/brandonocasey/rom-weaver/issues/24)) ([1b87942](https://github.com/brandonocasey/rom-weaver/commit/1b87942e00734c0caba0f5b6da79984f59682b27))
* **cargo:** restore xdvdfs dev-dependencies dropped by publish metadata ([8d75a39](https://github.com/brandonocasey/rom-weaver/commit/8d75a39892d2e392576a84d14e3a9338daae10a5))
* **chd:** bound split checksum workers ([2e95883](https://github.com/brandonocasey/rom-weaver/commit/2e9588368f8985bf5909c89b1b85454c88703711))
* **checksum:** corroborate snes copier header detection ([5a12cbe](https://github.com/brandonocasey/rom-weaver/commit/5a12cbe7daa76bb1ea2a4a4b5b495bc15c8a4bee))
* **ci:** drop --offline from third-party license metadata ([535299b](https://github.com/brandonocasey/rom-weaver/commit/535299bd0bff24197574506a729c300f6e7212c0))
* **ci:** let the Rust gate cancel with the run instead of failing ([#60](https://github.com/brandonocasey/rom-weaver/issues/60)) ([437353b](https://github.com/brandonocasey/rom-weaver/commit/437353b61dbe9dd3fa1e9f5feff46a4bc14e62f4))
* **ci:** match cloudflare already-exists error code 8000002 ([a990607](https://github.com/brandonocasey/rom-weaver/commit/a990607822db4ac395773590a6f18d63158b5e3a))
* **ci:** repair the pipeline from toolchain provisioning through e2e ([#13](https://github.com/brandonocasey/rom-weaver/issues/13)) ([670adab](https://github.com/brandonocasey/rom-weaver/commit/670adabbe297fe97050d8b1282df12b4f7dfcf26))
* **ci:** resolve Windows CLI binaries ([354adc7](https://github.com/brandonocasey/rom-weaver/commit/354adc776be41c57883edba2fe5ef10002a0b29d))
* **ci:** unbreak npm ci and the release workflow's pre-checkout gh calls ([#31](https://github.com/brandonocasey/rom-weaver/issues/31)) ([e945c2a](https://github.com/brandonocasey/rom-weaver/commit/e945c2abcb5822f4149720cf617b5e53560d4beb))
* **ci:** use npm.cmd on Windows ([0edab6a](https://github.com/brandonocasey/rom-weaver/commit/0edab6ab1fce39f2c3c59ffbba1906386e078c03))
* **cli:** align smoke and man packaging ([4a1ab01](https://github.com/brandonocasey/rom-weaver/commit/4a1ab0169dca3aea826063e9ada45cbdfebe5726))
* **cli:** migrate remaining wasm payloads, scripts, and expect/assume edges ([4ad7de3](https://github.com/brandonocasey/rom-weaver/commit/4ad7de386a480fc7a50493d83d08a85bf1e5ba19))
* **cli:** reject patch output aliases ([d4cf798](https://github.com/brandonocasey/rom-weaver/commit/d4cf798b6e1d71dc2750cd675af180b7b5e8357d))
* **cli:** silence bundle context warning ([7b53012](https://github.com/brandonocasey/rom-weaver/commit/7b53012a95ffdda842668f0077ad35a34aaf8cc5))
* **cli:** update user-facing strings that named removed flags ([5a9e7e2](https://github.com/brandonocasey/rom-weaver/commit/5a9e7e2bf165fac677934c5dd277093b82111375))
* **config:** exclude vendored rust from fmt gate ([9f38de5](https://github.com/brandonocasey/rom-weaver/commit/9f38de516089297565e78a52af0f02845240fec8))
* **containers:** make extraction transactional ([abf0c6e](https://github.com/brandonocasey/rom-weaver/commit/abf0c6e10c6bd0542935337f512031d654c88ef8))
* **core:** report compression worker panics ([ba2d92d](https://github.com/brandonocasey/rom-weaver/commit/ba2d92d2aab783b2a432735467f19b8daf125238))
* **deps:** restore vendor submodule gitlinks ([6c737be](https://github.com/brandonocasey/rom-weaver/commit/6c737be0f3efe28be79086b9c3f62e8d9d3364f4))
* **docker:** let the CLI image run as any --user ([7d01bec](https://github.com/brandonocasey/rom-weaver/commit/7d01beccef74ae0cf6ca790755fe4b0a9340d4a2))
* **docker:** make the build caches actually cache ([#46](https://github.com/brandonocasey/rom-weaver/issues/46)) ([c0f913b](https://github.com/brandonocasey/rom-weaver/commit/c0f913b129bed0c3be8140d4c3e5b6c69c893795))
* **docker:** set pipefail for piped builder RUNs ([e42bc80](https://github.com/brandonocasey/rom-weaver/commit/e42bc80b1d8e17b51093720956eb7aa051bbef6a))
* **docs:** stop doctoc rewriting non-markdown files ([e3f09b2](https://github.com/brandonocasey/rom-weaver/commit/e3f09b2cf2d12f40c2b337ba923a87280d4ab0be))
* **e2e:** pass inputs with explicit flags ([5c58a6c](https://github.com/brandonocasey/rom-weaver/commit/5c58a6cf1ccee2f8ecb492520f2392a549ff6f4c))
* **gdrom:** harden ISO writer layout ([e4b34cd](https://github.com/brandonocasey/rom-weaver/commit/e4b34cd5843b434fc9efd5c4c38c5ec4211a7572))
* **libarchive:** relay 7z LZMA2 MT progress while a drain waits on a worker ([#61](https://github.com/brandonocasey/rom-weaver/issues/61)) ([2dd0011](https://github.com/brandonocasey/rom-weaver/commit/2dd0011c6f157fb4805f1b85e036dd85e801e8a0))
* **metadata:** normalize author name ([2464b90](https://github.com/brandonocasey/rom-weaver/commit/2464b905a72a68c4a3ff556da1e670c54e54cc8f))
* **nod:** resync vendored fork with upstream, dropping read-on-main ([3b982cf](https://github.com/brandonocasey/rom-weaver/commit/3b982cfbcc0af1148a2b6ef054307a84af9465d4))
* **prototype:** refine narrow layout ([73e3605](https://github.com/brandonocasey/rom-weaver/commit/73e360536cd4955de3fa4f0f3e86688dc25ef9de))
* **pwa:** serialize COEP mode hydration ([2d25aeb](https://github.com/brandonocasey/rom-weaver/commit/2d25aebd81ea60d469977a6bb6b5a7c7a864e238))
* **react:** align footer and theme icon ([21bdb22](https://github.com/brandonocasey/rom-weaver/commit/21bdb22ca003da9fdb477e0886db418dc599b2a5))
* **react:** anchor update banner to measured dock height ([440839a](https://github.com/brandonocasey/rom-weaver/commit/440839a2ee26f58fc458546b73082a26188dbe79))
* **react:** avoid dead iOS save fallback ([aac1aea](https://github.com/brandonocasey/rom-weaver/commit/aac1aea1984dab3fad75db3b1cb944b05283c774))
* **react:** clarify empty workflow motion ([53ba085](https://github.com/brandonocasey/rom-weaver/commit/53ba08501d21535b68de97217510d4a2051039f4))
* **react:** clarify output header mode ([c52cb5d](https://github.com/brandonocasey/rom-weaver/commit/c52cb5d7de3da274117c4903f0a6a541e86c0509))
* **react:** cluster mobile masthead tools, 44px touch targets ([a814786](https://github.com/brandonocasey/rom-weaver/commit/a81478602ae3b1d29f4e95ee1ae163fc6c3de4a0))
* **react:** commit pointer reorders reliably ([c711442](https://github.com/brandonocasey/rom-weaver/commit/c7114429786fe3c1f00584bae55b0e75d020de83))
* **react:** drop empty patch options drawers outside bundle-edit mode ([cebc6a4](https://github.com/brandonocasey/rom-weaver/commit/cebc6a43b0324f394f5dcd56a8f5e00b98d4077e))
* **react:** fall back to a generic drop-input label ([fac1399](https://github.com/brandonocasey/rom-weaver/commit/fac13992d0022102b0a54e2dbbe80cec063027d1))
* **react:** fit label and hash on one line at 300px ([bca426c](https://github.com/brandonocasey/rom-weaver/commit/bca426cb3b07e9b4160ed7f9e9b9efd3211cd6fd))
* **react:** flatten hero drop-zone crossfade on tab switch ([b2f4785](https://github.com/brandonocasey/rom-weaver/commit/b2f4785b68aa0e77826caeca5b1346a65b56ed82))
* **react:** gate nested chd split ([67db530](https://github.com/brandonocasey/rom-weaver/commit/67db530ba006c8d931658da41c91ef5dad34f1c5))
* **react:** harden runner lifecycle ([e66bddc](https://github.com/brandonocasey/rom-weaver/commit/e66bddc78c03fd8a9a5a6792fa1ad6fdaf21539f))
* **react:** header pin on the meta line, themed check add/remove, edits re-verify ([4dd65fc](https://github.com/brandonocasey/rom-weaver/commit/4dd65fcab94cf0645118f2f01fd9a674f05e0c91))
* **react:** hide internal operations scratch dir from surfaced paths ([b6621b8](https://github.com/brandonocasey/rom-weaver/commit/b6621b8a579727aba89497757c360f29020ac2f1))
* **react:** hold long hashes to one line ([c0578f8](https://github.com/brandonocasey/rom-weaver/commit/c0578f8ea5fc7d14a230257aa908ff9cbca8ef52))
* **react:** inset checks chip and hint from frame ([163d786](https://github.com/brandonocasey/rom-weaver/commit/163d786eb936626dd8c504f10685221303ce2f02))
* **react:** integrate tools input hero ([473ccc6](https://github.com/brandonocasey/rom-weaver/commit/473ccc67e3da03d0a921699c81c0904eae6b0ee5))
* **react:** isolate ios wasm workers ([46538f4](https://github.com/brandonocasey/rom-weaver/commit/46538f41eb4da37e22ed84e031e3491f414daf32))
* **react:** isolate runtime output lifetimes ([3b8faae](https://github.com/brandonocasey/rom-weaver/commit/3b8faaed3556aeaf98bf4cb1f98fd38c94b413b0))
* **react:** keep help popovers visible ([3293019](https://github.com/brandonocasey/rom-weaver/commit/329301905af585f045edcd8d548d9bb26766ffba))
* **react:** keep mobile update toast in flow ([652ed93](https://github.com/brandonocasey/rom-weaver/commit/652ed93d4eee72fabb732dcb2e37b0f605232fc5))
* **react:** keep staged patch names visible ([4edde8f](https://github.com/brandonocasey/rom-weaver/commit/4edde8fd7dda169b2340fb7288f5bd5b8ac53858))
* **react:** label bundle action format ([961c9db](https://github.com/brandonocasey/rom-weaver/commit/961c9db1a81256ef5bf6ecfefbcb90835cf48a88))
* **react:** ladder down configured shared-memory max ([78477c1](https://github.com/brandonocasey/rom-weaver/commit/78477c18c3c36fd6f6f88a3cf7e28707858db0b7))
* **react:** limit quota error context ([25acbc0](https://github.com/brandonocasey/rom-weaver/commit/25acbc032af3d979a32956b3caf90bb73050ee4a))
* **react:** make mobile footer full width ([203eeec](https://github.com/brandonocasey/rom-weaver/commit/203eeecd0031102f5342933c82cd8a13b1a35b5e))
* **react:** match paired BYTES check seam to row edges ([6dd6904](https://github.com/brandonocasey/rom-weaver/commit/6dd690436e028f601fd675998b66bfe2e7c2e995))
* **react:** meet WCAG 2.2 target-size + contrast in patch UI ([366ced3](https://github.com/brandonocasey/rom-weaver/commit/366ced3b8a8e1e8167504bd5d6ac16c89eb0fb89))
* **react:** move mobile nav to masthead ([cf21be1](https://github.com/brandonocasey/rom-weaver/commit/cf21be1b6979e6267786b6998505b9d4d07b7f7e))
* **react:** move Select all toolbar to bottom of patch-select modal ([07c52f3](https://github.com/brandonocasey/rom-weaver/commit/07c52f3f9055c27f72319ac7f1d140892448f367))
* **react:** own OPFS-backed source lifetimes ([51ad4f5](https://github.com/brandonocasey/rom-weaver/commit/51ad4f55a76851f8884e262833cc54d164ed2959))
* **react:** pair short expected-rom check rows like the resolved card ([bfa7f40](https://github.com/brandonocasey/rom-weaver/commit/bfa7f4099520add533c51f348a2096274de2f6a2))
* **react:** polish pinned output step and output-name alignment ([a7d3267](https://github.com/brandonocasey/rom-weaver/commit/a7d326752b9201ec1d469a021432a27ddca98535))
* **react:** preserve staged source identity ([7861299](https://github.com/brandonocasey/rom-weaver/commit/7861299a2a4b3e6029fabdc55d3f33a95cc8737a))
* **react:** prevent mobile footer overflow ([bcc74f7](https://github.com/brandonocasey/rom-weaver/commit/bcc74f7dfba05170c90efe70644988ef2292ba75))
* **react:** reconcile strict lint rebase ([367ae8b](https://github.com/brandonocasey/rom-weaver/commit/367ae8ba6de1ce99708862fc1550f06d4bb2c2d2))
* **react:** recover dropped files without directory entries ([e4613d8](https://github.com/brandonocasey/rom-weaver/commit/e4613d85c09a9a1485e9ed35b9158a3a4ba46840))
* **react:** rename output for enabled patches ([467f96e](https://github.com/brandonocasey/rom-weaver/commit/467f96e9a39c6a6adb06a6683d75f34f4063e2ec))
* **react:** report active extraction time ([99d5400](https://github.com/brandonocasey/rom-weaver/commit/99d5400ef31fe18e96f7aa7106803082983e7c76))
* **react:** reveal workflows during staging ([5fe2e4a](https://github.com/brandonocasey/rom-weaver/commit/5fe2e4acbc7ca28c2c824afbfc6cb28e82c14da9))
* **react:** satisfy biome defaults ([73c916b](https://github.com/brandonocasey/rom-weaver/commit/73c916b7f6eea0575012193441cbec912ad0e2c9))
* **react:** satisfy strict lint checks ([b0fb057](https://github.com/brandonocasey/rom-weaver/commit/b0fb05736c8f3dd54d76653013796207b6aa6fcc))
* **react:** serialize apply drop routing ([1f4f008](https://github.com/brandonocasey/rom-weaver/commit/1f4f008970ea9e3959e2e8d13fe9bdce2711bf73))
* **react:** share the url hash between the tab router and bundle-edit mode ([881462e](https://github.com/brandonocasey/rom-weaver/commit/881462e9b52e1b34c5f00c80020b012311926d71))
* **react:** sharpen weave hero copy to decompressed-rom + download framing ([0c5df9e](https://github.com/brandonocasey/rom-weaver/commit/0c5df9e547a553f78fa2fca52866e1622b302b17))
* **react:** shorten build version display ([baac954](https://github.com/brandonocasey/rom-weaver/commit/baac954c707ccaba15858e290128fbd1813d0b85))
* **react:** show extract chain for bundle inputs ([29297e8](https://github.com/brandonocasey/rom-weaver/commit/29297e874c2872a090802fdbd3fbff9cb021af77))
* **react:** stabilize browser input staging ([089c81c](https://github.com/brandonocasey/rom-weaver/commit/089c81ce711bba20792769dacce05ae10af7992d))
* **react:** stop ios lag and view-transition flicker ([5b5b6fb](https://github.com/brandonocasey/rom-weaver/commit/5b5b6fbb2c2342b5c8899d6d69c042c03989293a))
* **react:** stop wiping shared OPFS storage ([2dcad83](https://github.com/brandonocasey/rom-weaver/commit/2dcad8380475765b34de6e4d2729595a6fb15bd5))
* **react:** strip operations scratch dir from patch selection breadcrumbs ([d0f024e](https://github.com/brandonocasey/rom-weaver/commit/d0f024e49bb903b3dd50da3c55ba073dc5713aab))
* **react:** unify check-value sizing, hold one line at 300px ([62afeff](https://github.com/brandonocasey/rom-weaver/commit/62afeff800e2ea7f9d6693e68709fd9cc990dbda))
* **react:** unify form control text size on ios ([a78e69e](https://github.com/brandonocasey/rom-weaver/commit/a78e69e72c86823ca4b3cc44cd2ed804140ce3db))
* **react:** update project links ([1b0c597](https://github.com/brandonocasey/rom-weaver/commit/1b0c5978876e3a25f4568d2a6f934efbb27abea2))
* **react:** use server.ws for vite hmr options ([3a4d11b](https://github.com/brandonocasey/rom-weaver/commit/3a4d11b6f99e294848a59169fe663b83c1f2f8a5))
* **react:** widen single patch card ([34233f0](https://github.com/brandonocasey/rom-weaver/commit/34233f03cbf396320232188b143ed358d2594dad))
* **release:** aggregate prerelease changelogs ([#22](https://github.com/brandonocasey/rom-weaver/issues/22)) ([421618f](https://github.com/brandonocasey/rom-weaver/commit/421618f8df984ce87baf8f3d46c47a0bf1947821))
* **release:** keep prereleases off latest for npm and docker ([651c1ac](https://github.com/brandonocasey/rom-weaver/commit/651c1ac78c066a4f9607eef7891dcd6dc073a35d))
* **release:** name the prerelease channel beta everywhere ([401c105](https://github.com/brandonocasey/rom-weaver/commit/401c105312c80b75180cc7b3f51952cb5ac951e3))
* resolve open CodeQL security alerts ([#29](https://github.com/brandonocasey/rom-weaver/issues/29)) ([43f49fd](https://github.com/brandonocasey/rom-weaver/commit/43f49fde351149c8f201f426754717c2152dadbf))
* **rust:** remove lint suppression debt ([6064640](https://github.com/brandonocasey/rom-weaver/commit/6064640cc3e216bca51a28323b3c6de5ba62d733))
* **typegen:** retain ppf undo exports ([88c36aa](https://github.com/brandonocasey/rom-weaver/commit/88c36aa1dcdb3d63eeec0791e3c906cfb940784f))
* **vendor:** repair vendored test targets exposed by workspace membership ([12c6b91](https://github.com/brandonocasey/rom-weaver/commit/12c6b91f1d06f4582b8cc22c5f5bba9d64046ec3))
* **wasm:** add multi-select host import ([c624824](https://github.com/brandonocasey/rom-weaver/commit/c6248245b4d3a065c5ec17f7215efdefaba7a1c9))
* **webapp:** align log header controls ([6e5ae23](https://github.com/brandonocasey/rom-weaver/commit/6e5ae2350be5e9d7f2bd17edc2d99647227d93ac))
* **webapp:** cancel pending-drop timers on unmount ([#49](https://github.com/brandonocasey/rom-weaver/issues/49)) ([aba587d](https://github.com/brandonocasey/rom-weaver/commit/aba587d0e1541d8da5722740ecfa4d37748a31fa))
* **webapp:** compress the generated service worker ([abfb014](https://github.com/brandonocasey/rom-weaver/commit/abfb0149084d68d565201509b8471e864236065d))
* **webapp:** derive nested thread worker URL from the worker's own script ([#30](https://github.com/brandonocasey/rom-weaver/issues/30)) ([e04e8fd](https://github.com/brandonocasey/rom-weaver/commit/e04e8fd2e6ebc1e2d9c1dea36b73c7a22bbe1d55))
* **webapp:** drop CNAME from the static asset copy list ([3e0ab2e](https://github.com/brandonocasey/rom-weaver/commit/3e0ab2e75bd92022998f8d42f542b949bccc0d60))
* **webapp:** emit gzip siblings alongside brotli ([5fd2e07](https://github.com/brandonocasey/rom-weaver/commit/5fd2e07db1e33800614429de6193c9e6e3e716b9))
* **webapp:** group discs during staging ([c583163](https://github.com/brandonocasey/rom-weaver/commit/c583163a89d7a051984e43052ecd0edc3289d6f5))
* **webapp:** keep chained patch verdicts through readiness ([0825c43](https://github.com/brandonocasey/rom-weaver/commit/0825c43e835bba48b272e2781238a19560be997f))
* **webapp:** keep log actions right aligned ([5b80433](https://github.com/brandonocasey/rom-weaver/commit/5b80433ea55d64316c4e038f5dad67628f30e552))
* **webapp:** keep progress cancel off the bar on phones ([334e703](https://github.com/brandonocasey/rom-weaver/commit/334e7033d532c8253b8fa9df16a66ca206f7c891))
* **webapp:** move disc checksum timing ([3a957ad](https://github.com/brandonocasey/rom-weaver/commit/3a957adf6fe5d19952513ba8ec2cff793b988da4))
* **webapp:** patch brace-expansion DoS advisories ([e7be870](https://github.com/brandonocasey/rom-weaver/commit/e7be87020f941bf6379502b0d2ddb2879517bf9d))
* **webapp:** preserve patchless output extension ([82ddaf9](https://github.com/brandonocasey/rom-weaver/commit/82ddaf92fbb769a8c506b7356257b8a792224e74))
* **webapp:** preserve staging fallbacks ([37c7847](https://github.com/brandonocasey/rom-weaver/commit/37c7847b7fd7abccfd1b114c0fd7afe8436dd3ae))
* **webapp:** prevent duplicate validation ([c2d4326](https://github.com/brandonocasey/rom-weaver/commit/c2d43264cf857a7508d90591fe96100546b8e875))
* **webapp:** regenerate first-weave sample at bundle v1 ([f7948b0](https://github.com/brandonocasey/rom-weaver/commit/f7948b009bacb08d71bac841db5138e6b82d5549))
* **webapp:** restore Create tab label ([1219dbe](https://github.com/brandonocasey/rom-weaver/commit/1219dbe39a73298e423cbc7b44c6817881824985))
* **webapp:** retire stale download when new files are dropped ([bc83d2f](https://github.com/brandonocasey/rom-weaver/commit/bc83d2fe63ce13051140398587793e4ea92e1eb7))
* **webapp:** retry OPFS removal while a handle is closing ([59644dc](https://github.com/brandonocasey/rom-weaver/commit/59644dc2d657fc6c290845866ebfb2cd453d9060))
* **webapp:** settle bundle verification ([fa57fa9](https://github.com/brandonocasey/rom-weaver/commit/fa57fa98cdda27c1bb8ac46be270039f78bb167c))
* **webapp:** show extracted files in drawer ([5b41a02](https://github.com/brandonocasey/rom-weaver/commit/5b41a0289724554903e22f31f16a115e8a3b551d))
* **webapp:** stack create sources and seat the swap hinge ([b5788ca](https://github.com/brandonocasey/rom-weaver/commit/b5788cad01d2d054873ee188afb08ee69a7049df))
* **webapp:** trace page-wide file drops ([8c68498](https://github.com/brandonocasey/rom-weaver/commit/8c68498a8450f393457121fa7a46e72b0ed15370))


### Performance Improvements

* **app:** batch independent patch validation into one wasm call ([c5a7063](https://github.com/brandonocasey/rom-weaver/commit/c5a7063a354a5876aa774cc34832ea1dd2ad46c1))
* **app:** skip container probe cascade for identified patch entries ([da5bd83](https://github.com/brandonocasey/rom-weaver/commit/da5bd8333f0fc65fa4c3f9cb280ee012de5a4c4c))
* **ci:** cache nightly wasm artifact ([3d8c290](https://github.com/brandonocasey/rom-weaver/commit/3d8c2900a632608bfb334fccddedaecacc682300))
* **ci:** shorten required workflow path ([7512274](https://github.com/brandonocasey/rom-weaver/commit/7512274f7805089d23610b960a3b12b608854854))
* **ci:** split macOS and webapp jobs off the critical path ([#62](https://github.com/brandonocasey/rom-weaver/issues/62)) ([ff4fa53](https://github.com/brandonocasey/rom-weaver/commit/ff4fa5338922a4924156623dacb920fd65d13a31))
* **core:** cache shared file blocks ([734df40](https://github.com/brandonocasey/rom-weaver/commit/734df40a1406f942aece88f006e56151b59e3054))
* **react:** defer mobile runner eviction until work drains ([d60f4ac](https://github.com/brandonocasey/rom-weaver/commit/d60f4ac2b2b05afc8bffce9686e8e05996e125c0))
* **react:** release idle warmup runner ([d143018](https://github.com/brandonocasey/rom-weaver/commit/d1430186d070fd25ab2e91bb12c6b0b4a5a169b5))
* **react:** reuse warm wasm runner for light ops on apple mobile ([98f6dc8](https://github.com/brandonocasey/rom-weaver/commit/98f6dc8b0b0bb1314693499bf31007731ea154a2))
* **react:** skip deep validation for disabled patches ([48f8607](https://github.com/brandonocasey/rom-weaver/commit/48f86070c59b7219f2e4a5c1d1e14a8e8ad6db1a))
* **release:** reuse tested wasm artifact ([524ec78](https://github.com/brandonocasey/rom-weaver/commit/524ec78209425711a821674e56af32f2c259882a))
* **webapp:** re-stage only the swapped patch on replace ([1b8f550](https://github.com/brandonocasey/rom-weaver/commit/1b8f5502151315c1aa5599d6de4e215c5cab5641))
* **webapp:** reduce first-drop latency ([a36b5b3](https://github.com/brandonocasey/rom-weaver/commit/a36b5b383512622efd5e15c769834053aa4264a1))


### Reverts

* **ci:** drop the Windows Rust toolchain cache ([#56](https://github.com/brandonocasey/rom-weaver/issues/56)) ([#58](https://github.com/brandonocasey/rom-weaver/issues/58)) ([9cc557a](https://github.com/brandonocasey/rom-weaver/commit/9cc557a49036cd3c72d5f475ed788e880012be94))
* **nod:** remove split codec gates ([2490c37](https://github.com/brandonocasey/rom-weaver/commit/2490c3721b781bf1c9ebfc38d47a7863ee14b388))
* **react:** drop pinned mobile output step ([ffa5371](https://github.com/brandonocasey/rom-weaver/commit/ffa53717eeaa4e3092c0c14fa54763ee21267a5d))


### Documentation

* **readme:** mark 0.6.3 first public release ([58a3351](https://github.com/brandonocasey/rom-weaver/commit/58a3351d4824ef3b81afddc45a9c2e7f192158e3))


### Code Refactoring

* **cli:** unify arg structs, filter enum, expect/assume tokens ([f2ccf9e](https://github.com/brandonocasey/rom-weaver/commit/f2ccf9e55472715f593f1fe6e6b66b1c588dedbc))
* **webapp:** rename workerThreads to threads ([443604f](https://github.com/brandonocasey/rom-weaver/commit/443604fe8f1cb98a3ac68c154955464e089c42e4))


### Continuous Integration

* **release:** build releases as drafts so immutability works ([#44](https://github.com/brandonocasey/rom-weaver/issues/44)) ([30478f6](https://github.com/brandonocasey/rom-weaver/commit/30478f60e397c703f560514f4f4e0a70f04a3f76))

## [0.6.2](https://github.com/brandonocasey/rom-weaver/compare/v0.6.2...v0.6.2) (2026-07-22)


### ⚠ BREAKING CHANGES

* **bundle:** reset bundle format to v1
* **cli:** unify arg structs, filter enum, expect/assume tokens
* **webapp:** the React form components' workerThreads prop is now threads.
* rename manifests to bundles

### Features

* **app:** basis-aware chain verification at apply time ([c50fc06](https://github.com/brandonocasey/rom-weaver/commit/c50fc06de47821cee388080a522b3de9c972c1fb))
* **app:** detect bundles by content not filename ([fda5e2f](https://github.com/brandonocasey/rom-weaver/commit/fda5e2f4f728ceea4df1db1098f0490cc4194e35))
* **app:** per-patch basis field in the bundle schema (v2) ([18ac390](https://github.com/brandonocasey/rom-weaver/commit/18ac390b444d91242808af44c2473d41160c7a68))
* **app:** verification planner + patch-validate --plan ([c53d073](https://github.com/brandonocasey/rom-weaver/commit/c53d073ca02f8111d5d925ddbe32df4b4abae8f0))
* **bundle:** preserve metadata on replacement ([a69cf5e](https://github.com/brandonocasey/rom-weaver/commit/a69cf5e97676568e859a862b82c24fafb2ca072f))
* **bundle:** reset bundle format to v1 ([91abe6f](https://github.com/brandonocasey/rom-weaver/commit/91abe6fcca8e424dbc833abcabece54bae19c6f9))
* **cargo:** publish workspace crates ([92135f9](https://github.com/brandonocasey/rom-weaver/commit/92135f9a9da456038eb026e591fe3b042b8a1018))
* **ci:** add pull request preview deployments ([5386f6f](https://github.com/brandonocasey/rom-weaver/commit/5386f6fdf16163de06e48542b051a7e675bcf63f))
* **ci:** cascade webapp deploys down the channel ladder ([521e696](https://github.com/brandonocasey/rom-weaver/commit/521e6960d272efb89bc8d4dbc967885af115e67b))
* **cli:** accept '-' stdin input for checksum and probe ([aedb4cc](https://github.com/brandonocasey/rom-weaver/commit/aedb4ccd78ebafb6053651b085e314d62e44a013))
* **cli:** add --color/--no-color, completions, unify entry ([b88bfba](https://github.com/brandonocasey/rom-weaver/commit/b88bfba5298f3e53e352887b516b3bf3c3f5f583))
* **cli:** add configurable log levels ([13a7775](https://github.com/brandonocasey/rom-weaver/commit/13a77754bfb02fbb621752bfaa1aac2ae3e06950))
* **cli:** add dependency trace flag ([a98891f](https://github.com/brandonocasey/rom-weaver/commit/a98891ffa5f0d32943267c8cb42bc5a94fdc8d50))
* **cli:** add prebuilt install methods ([23a2197](https://github.com/brandonocasey/rom-weaver/commit/23a2197ed6b848d85e1bfec3cf3cda96fcf62c17))
* **cli:** add weave alias for patch apply ([4653c0e](https://github.com/brandonocasey/rom-weaver/commit/4653c0e02102b94830bade3ec515b1529d12d9d4))
* **cli:** preflight input and output access ([f757fd9](https://github.com/brandonocasey/rom-weaver/commit/f757fd9bbd8780f1353af1b4232b4f35ecb3ea96))
* **cli:** publish native npm packages ([18544a2](https://github.com/brandonocasey/rom-weaver/commit/18544a27b36306b21a74711c4ab5f40c1d30e204))
* **cli:** unify bundle with apply + schema authoring ([6c088a0](https://github.com/brandonocasey/rom-weaver/commit/6c088a06e64c3a0f5aca53bc4e2dca91292c8339))
* **core:** granular patch check scopes ([636c796](https://github.com/brandonocasey/rom-weaver/commit/636c796e6f9828d2b68c1e92f58c1baa9aa9ba7a))
* **core:** name the path an i/o failure blames ([f442b29](https://github.com/brandonocasey/rom-weaver/commit/f442b29708d9271d4997bb29e7d2c49e4a875317))
* **docker:** publish major series tag from 1.0.0 on ([1bed0f0](https://github.com/brandonocasey/rom-weaver/commit/1bed0f02a7323f335ef9152338b4c5a499f4b309))
* **manifest:** reuse staged export sources ([4836b8d](https://github.com/brandonocasey/rom-weaver/commit/4836b8d08b8ab717c6c7a5c9ed35461d24c4bfa4))
* **patch:** add editable patch version/author metadata ([a3598e2](https://github.com/brandonocasey/rom-weaver/commit/a3598e23286d093801adb3b34bb47a6e67172c49))
* **patch:** add format-aware preflight ([57c56ba](https://github.com/brandonocasey/rom-weaver/commit/57c56ba5e31b8863e30f4369da4ecb19352d0322))
* **patches:** add typed Solid metadata ([a6bfa29](https://github.com/brandonocasey/rom-weaver/commit/a6bfa29b5c20d23a8acadf2ad33b1440c9e23d97))
* **patches:** auto-detect N64 byte order ([0dc3afd](https://github.com/brandonocasey/rom-weaver/commit/0dc3afdbf735a4926513c1e898d9de9084e78a37))
* **patches:** report normalized whole-file endpoint metadata ([ce4bf9f](https://github.com/brandonocasey/rom-weaver/commit/ce4bf9fc5a0f3a7a4306d758213e7a8e7e7ca4bc))
* **prototype:** add ROM edge cases ([f70e9dc](https://github.com/brandonocasey/rom-weaver/commit/f70e9dcb6fb9ed03d518e4a84fb1ad13d49a5896))
* **prototype:** explore patch layout ([f883ddf](https://github.com/brandonocasey/rom-weaver/commit/f883ddfef47838355a62d242e847afa649e34bfe))
* **react:** add guarded page reset ([889c217](https://github.com/brandonocasey/rom-weaver/commit/889c21741c43bf6067038e90ebeac39e4d0d7337))
* **react:** add host OPFS ingest ([1576031](https://github.com/brandonocasey/rom-weaver/commit/1576031c42fba1ef0747f87b09f9349657fc9281))
* **react:** add license attribution to settings dialog ([c028a0b](https://github.com/brandonocasey/rom-weaver/commit/c028a0b6454b213bc4ee59cfba0f651a4c6efccf))
* **react:** add mobile-forward webapp ([f75cbc6](https://github.com/brandonocasey/rom-weaver/commit/f75cbc6b3ca3d649dc91428a51a6d3baa864b6e0))
* **react:** add ppf undo tools workflow ([83c2691](https://github.com/brandonocasey/rom-weaver/commit/83c269171177c88b38e5614dd9686e960405f2c8))
* **react:** animate input identification ([b52a3b4](https://github.com/brandonocasey/rom-weaver/commit/b52a3b499f76ef7fdea181f84bab055268bb99de))
* **react:** author basis select + basis frozen into bundle exports ([d910b63](https://github.com/brandonocasey/rom-weaver/commit/d910b63195deb48833d8cb955cd5eb65c3240a62))
* **react:** bundle-edit mode gates authoring behind an explicit editor ([78dbf07](https://github.com/brandonocasey/rom-weaver/commit/78dbf07c3c0751c0ef879bbb5f3105c05b7b3b47))
* **react:** bytes field in patch verification and slotted expected-rom look ([c13a95c](https://github.com/brandonocasey/rom-weaver/commit/c13a95c9241b872349dae7765acefe8ffc80c8db))
* **react:** chain verdict chips + one-click order fix ([eb5e0e0](https://github.com/brandonocasey/rom-weaver/commit/eb5e0e08d7f3c7413037221d6c82428985aaeb85))
* **react:** content-probe non-canonical bundle json on drop ([19c3b79](https://github.com/brandonocasey/rom-weaver/commit/19c3b7913580881d8af1389137c7e5845e2d8849))
* **react:** edit patch name and description inline on the card in bundle-edit mode ([e3983e8](https://github.com/brandonocasey/rom-weaver/commit/e3983e8325f4c09463efff0d1907342130e58b73))
* **react:** empty-state landing hero ([e78d66a](https://github.com/brandonocasey/rom-weaver/commit/e78d66a80de792c3e0e38c7cbcd435de51b5dbff))
* **react:** fell-line drop-zone hero ([0099b8b](https://github.com/brandonocasey/rom-weaver/commit/0099b8bf3bc87613e84362b34f4b5170dc5149cd))
* **react:** fluid rhythm tokens across viewports ([8292eba](https://github.com/brandonocasey/rom-weaver/commit/8292eba841251a9cc7010191018172d9f8a6b8b5))
* **react:** format-aware bundle export action label ([a8ec95a](https://github.com/brandonocasey/rom-weaver/commit/a8ec95a6ae9fc588d5ee6727bac59d41a6202432))
* **react:** gate beta workflow navigation ([d9a181a](https://github.com/brandonocasey/rom-weaver/commit/d9a181a866427920fe483e221fa230a0f31ae70e))
* **react:** improve patch reorder controls ([017affa](https://github.com/brandonocasey/rom-weaver/commit/017affa71006314052a5e566ebba6af8410a8cd4))
* **react:** label apply timing and manifest export progress ([bbe8adc](https://github.com/brandonocasey/rom-weaver/commit/bbe8adc684ecaf39f37fc3dc207709710fc02eff))
* **react:** localize chain verification chrome + disc-track actuals fix ([3a92e34](https://github.com/brandonocasey/rom-weaver/commit/3a92e3461e1a62f10d7bda5c28b17e824ec99256))
* **react:** log startup config ([aca0ac5](https://github.com/brandonocasey/rom-weaver/commit/aca0ac55aa4d3a94909f47be81333094ec118392))
* **react:** make manifest export opt-in ([9b3fa3a](https://github.com/brandonocasey/rom-weaver/commit/9b3fa3a4b5dd5e98d84981ea77a13237758ff435))
* **react:** make manifest exports re-downloadable ([0ca013f](https://github.com/brandonocasey/rom-weaver/commit/0ca013fd6525a8769b2a475a89119a509f495799))
* **react:** mark rom rows from the chain-input patch's own checks ([a440db1](https://github.com/brandonocasey/rom-weaver/commit/a440db1914d2bb73b2d211af3461a5aca69b8346))
* **react:** masthead tool labels on wide screens ([637048d](https://github.com/brandonocasey/rom-weaver/commit/637048d32fb523f5e47b9a88b6a4af45f02a8cb3))
* **react:** morph hero into add-row on bench fill ([dfbcf33](https://github.com/brandonocasey/rom-weaver/commit/dfbcf3314272e614f9aefc2e5de11f759ebcc713))
* **react:** move patch card actions into a three-dot menu ([241b069](https://github.com/brandonocasey/rom-weaver/commit/241b06929127a7855819d770eabda69415fd1daf))
* **react:** patch card name, description, and extract polish ([221a7a7](https://github.com/brandonocasey/rom-weaver/commit/221a7a71590c2c925cf64bde606f657a87cdf67a))
* **react:** pin output step and slim dock on mobile ([143ac41](https://github.com/brandonocasey/rom-weaver/commit/143ac412b9ce205a56dd17db87aa28541f0ef11d))
* **react:** plan-driven output verification line ([33fc898](https://github.com/brandonocasey/rom-weaver/commit/33fc89824091ed6764830be1b5937de03fffa979))
* **react:** plan-fed ROM Expected group + base-conflict notice ([e03b363](https://github.com/brandonocasey/rom-weaver/commit/e03b363771a3c8decc568e38d1142ac01b8273f7))
* **react:** plan-mode chain validation ([0ec8365](https://github.com/brandonocasey/rom-weaver/commit/0ec8365b27ea237e8d0ab00607353195ff94bca0))
* **react:** refine responsive apply workflow ([92fd5b3](https://github.com/brandonocasey/rom-weaver/commit/92fd5b3b8840870a3d6be9ff86fef6c136e08e45))
* **react:** remove report-issue button from log dialog ([2a6630d](https://github.com/brandonocasey/rom-weaver/commit/2a6630d1f49819fdd07ce311a53193aaf343b36e))
* **react:** rename apply workflow to weave ([bd22716](https://github.com/brandonocasey/rom-weaver/commit/bd22716bfa6c9a5cb486cd633d72c83c2a39d8af))
* **react:** rename the apply tab to weave with bundle-forward hero copy ([24aa367](https://github.com/brandonocasey/rom-weaver/commit/24aa36780dea3f2f204661410f869b4fc7f06d30))
* **react:** show bundle package as apply options readout ([e24b0a3](https://github.com/brandonocasey/rom-weaver/commit/e24b0a3094ad1cc7d4400313ffbf5b1ebf95b810))
* **react:** show bundle package dropdown in output options synced to settings ([0a5a25b](https://github.com/brandonocasey/rom-weaver/commit/0a5a25b5672cc97a8df60cf4c95badf242880351))
* **react:** show card-like ghost steps on desktop ([0f3aef9](https://github.com/brandonocasey/rom-weaver/commit/0f3aef9a748e9920c404b8f6b8b3f1726cff3ea7))
* **react:** streamline input hero ([68aa4be](https://github.com/brandonocasey/rom-weaver/commit/68aa4bea3850976d78381bcd9d1d1fa5bc1ec5e1))
* **react:** structured fault well for failed patch validation ([b91e3ce](https://github.com/brandonocasey/rom-weaver/commit/b91e3ce8f9286e5b43c3cc89662364e8febcc780))
* **react:** two-column wide-bench layout ([c3db8cb](https://github.com/brandonocasey/rom-weaver/commit/c3db8cb89c1e140512fc1a1ea7c8be71a67fa5f7))
* **react:** unify header chrome and drop footer ([108abbb](https://github.com/brandonocasey/rom-weaver/commit/108abbb1c8545bd729143e68c000a0ecdcfd19ee))
* **react:** unify patch checks into one editable drawer, drop bundle-author mode ([00fa1fa](https://github.com/brandonocasey/rom-weaver/commit/00fa1fa4b28dd688556c1a5913ccc9b3643b1bc9))
* **react:** unify patch meta control slot ([05dd16b](https://github.com/brandonocasey/rom-weaver/commit/05dd16bdc012af797d8a455989e679f603f4db50))
* **react:** verify entered patch checks against the ROM ([53699a8](https://github.com/brandonocasey/rom-weaver/commit/53699a8150bd50b00142cc51c9ff5479e3af1eab))
* rename manifests to bundles ([d77b897](https://github.com/brandonocasey/rom-weaver/commit/d77b8971097f3fe74c76689283db206157e5887e))
* **wasm:** forward configurable log levels ([8dc45c2](https://github.com/brandonocasey/rom-weaver/commit/8dc45c223b8718b6c73e4a58cf6238ff4a8c1c10))
* **wasm:** raise linear memory ceiling to 4gib ([2ada45c](https://github.com/brandonocasey/rom-weaver/commit/2ada45c51a9111275dcbbc6327dfe7ec71c51c5c))
* **webapp:** add create sample assets ([#63](https://github.com/brandonocasey/rom-weaver/issues/63)) ([5843528](https://github.com/brandonocasey/rom-weaver/commit/5843528b840ae0eeb136c45dd3a2213ab1726608))
* **webapp:** add first weave demo ([fdf0b2e](https://github.com/brandonocasey/rom-weaver/commit/fdf0b2e3aa72c461d72a11eba25c6df5cbc16ee5))
* **webapp:** adopt renamed CLI arg wire fields ([3a350b7](https://github.com/brandonocasey/rom-weaver/commit/3a350b77b4e18464d6c13f0d6dedd85df425c59e))
* **webapp:** channel identity + selectable accent themes ([b0b510e](https://github.com/brandonocasey/rom-weaver/commit/b0b510ef486aca5746959e6c9baaefb260509263))
* **webapp:** clarify patch preflight ([10f84eb](https://github.com/brandonocasey/rom-weaver/commit/10f84eb6fbcfacaace9671678e9fd1ffe16f5a2a))
* **webapp:** improve patch selection dialog ([394b180](https://github.com/brandonocasey/rom-weaver/commit/394b180887a0ce48144fac8b43db067e9cb09e5a))
* **webapp:** re-dye the logo per accent and per-channel app icons ([e704e68](https://github.com/brandonocasey/rom-weaver/commit/e704e681fa988ad88fea0856385b7ddc371b8ef1))
* **webapp:** redirect www to the bare apex ([7175fe6](https://github.com/brandonocasey/rom-weaver/commit/7175fe6e0b6428d69c874919a9f1bc78195ad2f9))
* **webapp:** relabel donate link as tip ([c4aa94f](https://github.com/brandonocasey/rom-weaver/commit/c4aa94f836214b7919ec6894c3b322362c172e08))
* **webapp:** replace a patch from an archive ([a9e9049](https://github.com/brandonocasey/rom-weaver/commit/a9e9049cddffc13d3e1fecc638bd18cf503ba2e3))
* **webapp:** show accent colours as swatches, drop the channel URL override ([1aaf26b](https://github.com/brandonocasey/rom-weaver/commit/1aaf26b2d3f4bb19d5dbcbba8176f80cd3892a13))
* **webapp:** virtualize log dialog trace list ([4f34205](https://github.com/brandonocasey/rom-weaver/commit/4f3420583635310348982440bba78414c1c2aac9))
* **webapp:** warn on doubled output extension ([f1bea83](https://github.com/brandonocasey/rom-weaver/commit/f1bea83f8bd210593cac833eb8ad2c810eb394eb))


### Bug Fixes

* **app:** gate bundle entry outputChecks to chain-prefix selections ([567ed81](https://github.com/brandonocasey/rom-weaver/commit/567ed810f4548d3eb21bc5589c362350196b9702))
* **app:** verify no-evidence patches against base ([dd5668a](https://github.com/brandonocasey/rom-weaver/commit/dd5668a0aee7e7a15f819d77a03b33b62b99be2e))
* **browser:** stabilize workflow staging ([eba0510](https://github.com/brandonocasey/rom-weaver/commit/eba0510cb2874f10ddac67079a34f8d2ef8370ed))
* **bundle:** host schema $id on github pages ([e5be829](https://github.com/brandonocasey/rom-weaver/commit/e5be829b90a3ae91f97674f57825eb373ee892a6))
* **bundle:** point schema $id at rom-weaver.com ([4ada54f](https://github.com/brandonocasey/rom-weaver/commit/4ada54f39b3b3a9dd0abaeefc24719d7cf02f3eb))
* **cargo:** make workspace crates publishable ([#24](https://github.com/brandonocasey/rom-weaver/issues/24)) ([1b87942](https://github.com/brandonocasey/rom-weaver/commit/1b87942e00734c0caba0f5b6da79984f59682b27))
* **cargo:** restore xdvdfs dev-dependencies dropped by publish metadata ([8d75a39](https://github.com/brandonocasey/rom-weaver/commit/8d75a39892d2e392576a84d14e3a9338daae10a5))
* **chd:** bound split checksum workers ([2e95883](https://github.com/brandonocasey/rom-weaver/commit/2e9588368f8985bf5909c89b1b85454c88703711))
* **checksum:** corroborate snes copier header detection ([5a12cbe](https://github.com/brandonocasey/rom-weaver/commit/5a12cbe7daa76bb1ea2a4a4b5b495bc15c8a4bee))
* **ci:** drop --offline from third-party license metadata ([535299b](https://github.com/brandonocasey/rom-weaver/commit/535299bd0bff24197574506a729c300f6e7212c0))
* **ci:** let the Rust gate cancel with the run instead of failing ([#60](https://github.com/brandonocasey/rom-weaver/issues/60)) ([437353b](https://github.com/brandonocasey/rom-weaver/commit/437353b61dbe9dd3fa1e9f5feff46a4bc14e62f4))
* **ci:** match cloudflare already-exists error code 8000002 ([a990607](https://github.com/brandonocasey/rom-weaver/commit/a990607822db4ac395773590a6f18d63158b5e3a))
* **ci:** repair the pipeline from toolchain provisioning through e2e ([#13](https://github.com/brandonocasey/rom-weaver/issues/13)) ([670adab](https://github.com/brandonocasey/rom-weaver/commit/670adabbe297fe97050d8b1282df12b4f7dfcf26))
* **ci:** resolve Windows CLI binaries ([354adc7](https://github.com/brandonocasey/rom-weaver/commit/354adc776be41c57883edba2fe5ef10002a0b29d))
* **ci:** unbreak npm ci and the release workflow's pre-checkout gh calls ([#31](https://github.com/brandonocasey/rom-weaver/issues/31)) ([e945c2a](https://github.com/brandonocasey/rom-weaver/commit/e945c2abcb5822f4149720cf617b5e53560d4beb))
* **cli:** align smoke and man packaging ([4a1ab01](https://github.com/brandonocasey/rom-weaver/commit/4a1ab0169dca3aea826063e9ada45cbdfebe5726))
* **cli:** migrate remaining wasm payloads, scripts, and expect/assume edges ([4ad7de3](https://github.com/brandonocasey/rom-weaver/commit/4ad7de386a480fc7a50493d83d08a85bf1e5ba19))
* **cli:** reject patch output aliases ([d4cf798](https://github.com/brandonocasey/rom-weaver/commit/d4cf798b6e1d71dc2750cd675af180b7b5e8357d))
* **cli:** silence bundle context warning ([7b53012](https://github.com/brandonocasey/rom-weaver/commit/7b53012a95ffdda842668f0077ad35a34aaf8cc5))
* **cli:** update user-facing strings that named removed flags ([5a9e7e2](https://github.com/brandonocasey/rom-weaver/commit/5a9e7e2bf165fac677934c5dd277093b82111375))
* **config:** exclude vendored rust from fmt gate ([9f38de5](https://github.com/brandonocasey/rom-weaver/commit/9f38de516089297565e78a52af0f02845240fec8))
* **containers:** make extraction transactional ([abf0c6e](https://github.com/brandonocasey/rom-weaver/commit/abf0c6e10c6bd0542935337f512031d654c88ef8))
* **core:** report compression worker panics ([ba2d92d](https://github.com/brandonocasey/rom-weaver/commit/ba2d92d2aab783b2a432735467f19b8daf125238))
* **deps:** restore vendor submodule gitlinks ([6c737be](https://github.com/brandonocasey/rom-weaver/commit/6c737be0f3efe28be79086b9c3f62e8d9d3364f4))
* **docker:** let the CLI image run as any --user ([7d01bec](https://github.com/brandonocasey/rom-weaver/commit/7d01beccef74ae0cf6ca790755fe4b0a9340d4a2))
* **docker:** make the build caches actually cache ([#46](https://github.com/brandonocasey/rom-weaver/issues/46)) ([c0f913b](https://github.com/brandonocasey/rom-weaver/commit/c0f913b129bed0c3be8140d4c3e5b6c69c893795))
* **docker:** set pipefail for piped builder RUNs ([e42bc80](https://github.com/brandonocasey/rom-weaver/commit/e42bc80b1d8e17b51093720956eb7aa051bbef6a))
* **docs:** stop doctoc rewriting non-markdown files ([e3f09b2](https://github.com/brandonocasey/rom-weaver/commit/e3f09b2cf2d12f40c2b337ba923a87280d4ab0be))
* **e2e:** pass inputs with explicit flags ([5c58a6c](https://github.com/brandonocasey/rom-weaver/commit/5c58a6cf1ccee2f8ecb492520f2392a549ff6f4c))
* **gdrom:** harden ISO writer layout ([e4b34cd](https://github.com/brandonocasey/rom-weaver/commit/e4b34cd5843b434fc9efd5c4c38c5ec4211a7572))
* **libarchive:** relay 7z LZMA2 MT progress while a drain waits on a worker ([#61](https://github.com/brandonocasey/rom-weaver/issues/61)) ([2dd0011](https://github.com/brandonocasey/rom-weaver/commit/2dd0011c6f157fb4805f1b85e036dd85e801e8a0))
* **metadata:** normalize author name ([2464b90](https://github.com/brandonocasey/rom-weaver/commit/2464b905a72a68c4a3ff556da1e670c54e54cc8f))
* **nod:** resync vendored fork with upstream, dropping read-on-main ([3b982cf](https://github.com/brandonocasey/rom-weaver/commit/3b982cfbcc0af1148a2b6ef054307a84af9465d4))
* **prototype:** refine narrow layout ([73e3605](https://github.com/brandonocasey/rom-weaver/commit/73e360536cd4955de3fa4f0f3e86688dc25ef9de))
* **pwa:** serialize COEP mode hydration ([2d25aeb](https://github.com/brandonocasey/rom-weaver/commit/2d25aebd81ea60d469977a6bb6b5a7c7a864e238))
* **react:** align footer and theme icon ([21bdb22](https://github.com/brandonocasey/rom-weaver/commit/21bdb22ca003da9fdb477e0886db418dc599b2a5))
* **react:** anchor update banner to measured dock height ([440839a](https://github.com/brandonocasey/rom-weaver/commit/440839a2ee26f58fc458546b73082a26188dbe79))
* **react:** avoid dead iOS save fallback ([aac1aea](https://github.com/brandonocasey/rom-weaver/commit/aac1aea1984dab3fad75db3b1cb944b05283c774))
* **react:** clarify empty workflow motion ([53ba085](https://github.com/brandonocasey/rom-weaver/commit/53ba08501d21535b68de97217510d4a2051039f4))
* **react:** clarify output header mode ([c52cb5d](https://github.com/brandonocasey/rom-weaver/commit/c52cb5d7de3da274117c4903f0a6a541e86c0509))
* **react:** cluster mobile masthead tools, 44px touch targets ([a814786](https://github.com/brandonocasey/rom-weaver/commit/a81478602ae3b1d29f4e95ee1ae163fc6c3de4a0))
* **react:** commit pointer reorders reliably ([c711442](https://github.com/brandonocasey/rom-weaver/commit/c7114429786fe3c1f00584bae55b0e75d020de83))
* **react:** drop empty patch options drawers outside bundle-edit mode ([cebc6a4](https://github.com/brandonocasey/rom-weaver/commit/cebc6a43b0324f394f5dcd56a8f5e00b98d4077e))
* **react:** fall back to a generic drop-input label ([fac1399](https://github.com/brandonocasey/rom-weaver/commit/fac13992d0022102b0a54e2dbbe80cec063027d1))
* **react:** fit label and hash on one line at 300px ([bca426c](https://github.com/brandonocasey/rom-weaver/commit/bca426cb3b07e9b4160ed7f9e9b9efd3211cd6fd))
* **react:** flatten hero drop-zone crossfade on tab switch ([b2f4785](https://github.com/brandonocasey/rom-weaver/commit/b2f4785b68aa0e77826caeca5b1346a65b56ed82))
* **react:** gate nested chd split ([67db530](https://github.com/brandonocasey/rom-weaver/commit/67db530ba006c8d931658da41c91ef5dad34f1c5))
* **react:** harden runner lifecycle ([e66bddc](https://github.com/brandonocasey/rom-weaver/commit/e66bddc78c03fd8a9a5a6792fa1ad6fdaf21539f))
* **react:** header pin on the meta line, themed check add/remove, edits re-verify ([4dd65fc](https://github.com/brandonocasey/rom-weaver/commit/4dd65fcab94cf0645118f2f01fd9a674f05e0c91))
* **react:** hide internal operations scratch dir from surfaced paths ([b6621b8](https://github.com/brandonocasey/rom-weaver/commit/b6621b8a579727aba89497757c360f29020ac2f1))
* **react:** hold long hashes to one line ([c0578f8](https://github.com/brandonocasey/rom-weaver/commit/c0578f8ea5fc7d14a230257aa908ff9cbca8ef52))
* **react:** inset checks chip and hint from frame ([163d786](https://github.com/brandonocasey/rom-weaver/commit/163d786eb936626dd8c504f10685221303ce2f02))
* **react:** integrate tools input hero ([473ccc6](https://github.com/brandonocasey/rom-weaver/commit/473ccc67e3da03d0a921699c81c0904eae6b0ee5))
* **react:** isolate ios wasm workers ([46538f4](https://github.com/brandonocasey/rom-weaver/commit/46538f41eb4da37e22ed84e031e3491f414daf32))
* **react:** isolate runtime output lifetimes ([3b8faae](https://github.com/brandonocasey/rom-weaver/commit/3b8faaed3556aeaf98bf4cb1f98fd38c94b413b0))
* **react:** keep help popovers visible ([3293019](https://github.com/brandonocasey/rom-weaver/commit/329301905af585f045edcd8d548d9bb26766ffba))
* **react:** keep mobile update toast in flow ([652ed93](https://github.com/brandonocasey/rom-weaver/commit/652ed93d4eee72fabb732dcb2e37b0f605232fc5))
* **react:** keep staged patch names visible ([4edde8f](https://github.com/brandonocasey/rom-weaver/commit/4edde8fd7dda169b2340fb7288f5bd5b8ac53858))
* **react:** label bundle action format ([961c9db](https://github.com/brandonocasey/rom-weaver/commit/961c9db1a81256ef5bf6ecfefbcb90835cf48a88))
* **react:** ladder down configured shared-memory max ([78477c1](https://github.com/brandonocasey/rom-weaver/commit/78477c18c3c36fd6f6f88a3cf7e28707858db0b7))
* **react:** limit quota error context ([25acbc0](https://github.com/brandonocasey/rom-weaver/commit/25acbc032af3d979a32956b3caf90bb73050ee4a))
* **react:** make mobile footer full width ([203eeec](https://github.com/brandonocasey/rom-weaver/commit/203eeecd0031102f5342933c82cd8a13b1a35b5e))
* **react:** match paired BYTES check seam to row edges ([6dd6904](https://github.com/brandonocasey/rom-weaver/commit/6dd690436e028f601fd675998b66bfe2e7c2e995))
* **react:** meet WCAG 2.2 target-size + contrast in patch UI ([366ced3](https://github.com/brandonocasey/rom-weaver/commit/366ced3b8a8e1e8167504bd5d6ac16c89eb0fb89))
* **react:** move mobile nav to masthead ([cf21be1](https://github.com/brandonocasey/rom-weaver/commit/cf21be1b6979e6267786b6998505b9d4d07b7f7e))
* **react:** move Select all toolbar to bottom of patch-select modal ([07c52f3](https://github.com/brandonocasey/rom-weaver/commit/07c52f3f9055c27f72319ac7f1d140892448f367))
* **react:** own OPFS-backed source lifetimes ([51ad4f5](https://github.com/brandonocasey/rom-weaver/commit/51ad4f55a76851f8884e262833cc54d164ed2959))
* **react:** pair short expected-rom check rows like the resolved card ([bfa7f40](https://github.com/brandonocasey/rom-weaver/commit/bfa7f4099520add533c51f348a2096274de2f6a2))
* **react:** polish pinned output step and output-name alignment ([a7d3267](https://github.com/brandonocasey/rom-weaver/commit/a7d326752b9201ec1d469a021432a27ddca98535))
* **react:** preserve staged source identity ([7861299](https://github.com/brandonocasey/rom-weaver/commit/7861299a2a4b3e6029fabdc55d3f33a95cc8737a))
* **react:** prevent mobile footer overflow ([bcc74f7](https://github.com/brandonocasey/rom-weaver/commit/bcc74f7dfba05170c90efe70644988ef2292ba75))
* **react:** reconcile strict lint rebase ([367ae8b](https://github.com/brandonocasey/rom-weaver/commit/367ae8ba6de1ce99708862fc1550f06d4bb2c2d2))
* **react:** recover dropped files without directory entries ([e4613d8](https://github.com/brandonocasey/rom-weaver/commit/e4613d85c09a9a1485e9ed35b9158a3a4ba46840))
* **react:** rename output for enabled patches ([467f96e](https://github.com/brandonocasey/rom-weaver/commit/467f96e9a39c6a6adb06a6683d75f34f4063e2ec))
* **react:** report active extraction time ([99d5400](https://github.com/brandonocasey/rom-weaver/commit/99d5400ef31fe18e96f7aa7106803082983e7c76))
* **react:** reveal workflows during staging ([5fe2e4a](https://github.com/brandonocasey/rom-weaver/commit/5fe2e4acbc7ca28c2c824afbfc6cb28e82c14da9))
* **react:** satisfy biome defaults ([73c916b](https://github.com/brandonocasey/rom-weaver/commit/73c916b7f6eea0575012193441cbec912ad0e2c9))
* **react:** satisfy strict lint checks ([b0fb057](https://github.com/brandonocasey/rom-weaver/commit/b0fb05736c8f3dd54d76653013796207b6aa6fcc))
* **react:** serialize apply drop routing ([1f4f008](https://github.com/brandonocasey/rom-weaver/commit/1f4f008970ea9e3959e2e8d13fe9bdce2711bf73))
* **react:** share the url hash between the tab router and bundle-edit mode ([881462e](https://github.com/brandonocasey/rom-weaver/commit/881462e9b52e1b34c5f00c80020b012311926d71))
* **react:** sharpen weave hero copy to decompressed-rom + download framing ([0c5df9e](https://github.com/brandonocasey/rom-weaver/commit/0c5df9e547a553f78fa2fca52866e1622b302b17))
* **react:** shorten build version display ([baac954](https://github.com/brandonocasey/rom-weaver/commit/baac954c707ccaba15858e290128fbd1813d0b85))
* **react:** show extract chain for bundle inputs ([29297e8](https://github.com/brandonocasey/rom-weaver/commit/29297e874c2872a090802fdbd3fbff9cb021af77))
* **react:** stabilize browser input staging ([089c81c](https://github.com/brandonocasey/rom-weaver/commit/089c81ce711bba20792769dacce05ae10af7992d))
* **react:** stop ios lag and view-transition flicker ([5b5b6fb](https://github.com/brandonocasey/rom-weaver/commit/5b5b6fbb2c2342b5c8899d6d69c042c03989293a))
* **react:** stop wiping shared OPFS storage ([2dcad83](https://github.com/brandonocasey/rom-weaver/commit/2dcad8380475765b34de6e4d2729595a6fb15bd5))
* **react:** strip operations scratch dir from patch selection breadcrumbs ([d0f024e](https://github.com/brandonocasey/rom-weaver/commit/d0f024e49bb903b3dd50da3c55ba073dc5713aab))
* **react:** unify check-value sizing, hold one line at 300px ([62afeff](https://github.com/brandonocasey/rom-weaver/commit/62afeff800e2ea7f9d6693e68709fd9cc990dbda))
* **react:** unify form control text size on ios ([a78e69e](https://github.com/brandonocasey/rom-weaver/commit/a78e69e72c86823ca4b3cc44cd2ed804140ce3db))
* **react:** update project links ([1b0c597](https://github.com/brandonocasey/rom-weaver/commit/1b0c5978876e3a25f4568d2a6f934efbb27abea2))
* **react:** use server.ws for vite hmr options ([3a4d11b](https://github.com/brandonocasey/rom-weaver/commit/3a4d11b6f99e294848a59169fe663b83c1f2f8a5))
* **react:** widen single patch card ([34233f0](https://github.com/brandonocasey/rom-weaver/commit/34233f03cbf396320232188b143ed358d2594dad))
* **release:** aggregate prerelease changelogs ([#22](https://github.com/brandonocasey/rom-weaver/issues/22)) ([421618f](https://github.com/brandonocasey/rom-weaver/commit/421618f8df984ce87baf8f3d46c47a0bf1947821))
* **release:** keep prereleases off latest for npm and docker ([651c1ac](https://github.com/brandonocasey/rom-weaver/commit/651c1ac78c066a4f9607eef7891dcd6dc073a35d))
* **release:** name the prerelease channel beta everywhere ([401c105](https://github.com/brandonocasey/rom-weaver/commit/401c105312c80b75180cc7b3f51952cb5ac951e3))
* resolve open CodeQL security alerts ([#29](https://github.com/brandonocasey/rom-weaver/issues/29)) ([43f49fd](https://github.com/brandonocasey/rom-weaver/commit/43f49fde351149c8f201f426754717c2152dadbf))
* **rust:** remove lint suppression debt ([6064640](https://github.com/brandonocasey/rom-weaver/commit/6064640cc3e216bca51a28323b3c6de5ba62d733))
* **test:** isolate browser test files ([b1313e8](https://github.com/brandonocasey/rom-weaver/commit/b1313e829add0ec7433778e9252789cd35c422eb))
* **typegen:** retain ppf undo exports ([88c36aa](https://github.com/brandonocasey/rom-weaver/commit/88c36aa1dcdb3d63eeec0791e3c906cfb940784f))
* **vendor:** repair vendored test targets exposed by workspace membership ([12c6b91](https://github.com/brandonocasey/rom-weaver/commit/12c6b91f1d06f4582b8cc22c5f5bba9d64046ec3))
* **wasm:** add multi-select host import ([c624824](https://github.com/brandonocasey/rom-weaver/commit/c6248245b4d3a065c5ec17f7215efdefaba7a1c9))
* **webapp:** align log header controls ([6e5ae23](https://github.com/brandonocasey/rom-weaver/commit/6e5ae2350be5e9d7f2bd17edc2d99647227d93ac))
* **webapp:** cancel pending-drop timers on unmount ([#49](https://github.com/brandonocasey/rom-weaver/issues/49)) ([aba587d](https://github.com/brandonocasey/rom-weaver/commit/aba587d0e1541d8da5722740ecfa4d37748a31fa))
* **webapp:** compress the generated service worker ([abfb014](https://github.com/brandonocasey/rom-weaver/commit/abfb0149084d68d565201509b8471e864236065d))
* **webapp:** derive nested thread worker URL from the worker's own script ([#30](https://github.com/brandonocasey/rom-weaver/issues/30)) ([e04e8fd](https://github.com/brandonocasey/rom-weaver/commit/e04e8fd2e6ebc1e2d9c1dea36b73c7a22bbe1d55))
* **webapp:** drop CNAME from the static asset copy list ([3e0ab2e](https://github.com/brandonocasey/rom-weaver/commit/3e0ab2e75bd92022998f8d42f542b949bccc0d60))
* **webapp:** emit gzip siblings alongside brotli ([5fd2e07](https://github.com/brandonocasey/rom-weaver/commit/5fd2e07db1e33800614429de6193c9e6e3e716b9))
* **webapp:** group discs during staging ([c583163](https://github.com/brandonocasey/rom-weaver/commit/c583163a89d7a051984e43052ecd0edc3289d6f5))
* **webapp:** keep chained patch verdicts through readiness ([0825c43](https://github.com/brandonocasey/rom-weaver/commit/0825c43e835bba48b272e2781238a19560be997f))
* **webapp:** keep log actions right aligned ([5b80433](https://github.com/brandonocasey/rom-weaver/commit/5b80433ea55d64316c4e038f5dad67628f30e552))
* **webapp:** keep progress cancel off the bar on phones ([334e703](https://github.com/brandonocasey/rom-weaver/commit/334e7033d532c8253b8fa9df16a66ca206f7c891))
* **webapp:** move disc checksum timing ([3a957ad](https://github.com/brandonocasey/rom-weaver/commit/3a957adf6fe5d19952513ba8ec2cff793b988da4))
* **webapp:** patch brace-expansion DoS advisories ([e7be870](https://github.com/brandonocasey/rom-weaver/commit/e7be87020f941bf6379502b0d2ddb2879517bf9d))
* **webapp:** preserve patchless output extension ([82ddaf9](https://github.com/brandonocasey/rom-weaver/commit/82ddaf92fbb769a8c506b7356257b8a792224e74))
* **webapp:** preserve staging fallbacks ([37c7847](https://github.com/brandonocasey/rom-weaver/commit/37c7847b7fd7abccfd1b114c0fd7afe8436dd3ae))
* **webapp:** prevent duplicate validation ([c2d4326](https://github.com/brandonocasey/rom-weaver/commit/c2d43264cf857a7508d90591fe96100546b8e875))
* **webapp:** regenerate first-weave sample at bundle v1 ([f7948b0](https://github.com/brandonocasey/rom-weaver/commit/f7948b009bacb08d71bac841db5138e6b82d5549))
* **webapp:** restore Create tab label ([1219dbe](https://github.com/brandonocasey/rom-weaver/commit/1219dbe39a73298e423cbc7b44c6817881824985))
* **webapp:** retire stale download when new files are dropped ([bc83d2f](https://github.com/brandonocasey/rom-weaver/commit/bc83d2fe63ce13051140398587793e4ea92e1eb7))
* **webapp:** retry OPFS removal while a handle is closing ([59644dc](https://github.com/brandonocasey/rom-weaver/commit/59644dc2d657fc6c290845866ebfb2cd453d9060))
* **webapp:** settle bundle verification ([fa57fa9](https://github.com/brandonocasey/rom-weaver/commit/fa57fa98cdda27c1bb8ac46be270039f78bb167c))
* **webapp:** show extracted files in drawer ([5b41a02](https://github.com/brandonocasey/rom-weaver/commit/5b41a0289724554903e22f31f16a115e8a3b551d))
* **webapp:** stack create sources and seat the swap hinge ([b5788ca](https://github.com/brandonocasey/rom-weaver/commit/b5788cad01d2d054873ee188afb08ee69a7049df))
* **webapp:** trace page-wide file drops ([8c68498](https://github.com/brandonocasey/rom-weaver/commit/8c68498a8450f393457121fa7a46e72b0ed15370))


### Performance Improvements

* **app:** batch independent patch validation into one wasm call ([c5a7063](https://github.com/brandonocasey/rom-weaver/commit/c5a7063a354a5876aa774cc34832ea1dd2ad46c1))
* **app:** skip container probe cascade for identified patch entries ([da5bd83](https://github.com/brandonocasey/rom-weaver/commit/da5bd8333f0fc65fa4c3f9cb280ee012de5a4c4c))
* **ci:** cache nightly wasm artifact ([3d8c290](https://github.com/brandonocasey/rom-weaver/commit/3d8c2900a632608bfb334fccddedaecacc682300))
* **ci:** shorten required workflow path ([7512274](https://github.com/brandonocasey/rom-weaver/commit/7512274f7805089d23610b960a3b12b608854854))
* **ci:** split macOS and webapp jobs off the critical path ([#62](https://github.com/brandonocasey/rom-weaver/issues/62)) ([ff4fa53](https://github.com/brandonocasey/rom-weaver/commit/ff4fa5338922a4924156623dacb920fd65d13a31))
* **core:** cache shared file blocks ([734df40](https://github.com/brandonocasey/rom-weaver/commit/734df40a1406f942aece88f006e56151b59e3054))
* **react:** defer mobile runner eviction until work drains ([d60f4ac](https://github.com/brandonocasey/rom-weaver/commit/d60f4ac2b2b05afc8bffce9686e8e05996e125c0))
* **react:** release idle warmup runner ([d143018](https://github.com/brandonocasey/rom-weaver/commit/d1430186d070fd25ab2e91bb12c6b0b4a5a169b5))
* **react:** reuse warm wasm runner for light ops on apple mobile ([98f6dc8](https://github.com/brandonocasey/rom-weaver/commit/98f6dc8b0b0bb1314693499bf31007731ea154a2))
* **react:** skip deep validation for disabled patches ([48f8607](https://github.com/brandonocasey/rom-weaver/commit/48f86070c59b7219f2e4a5c1d1e14a8e8ad6db1a))
* **release:** reuse tested wasm artifact ([524ec78](https://github.com/brandonocasey/rom-weaver/commit/524ec78209425711a821674e56af32f2c259882a))
* **webapp:** re-stage only the swapped patch on replace ([1b8f550](https://github.com/brandonocasey/rom-weaver/commit/1b8f5502151315c1aa5599d6de4e215c5cab5641))
* **webapp:** reduce first-drop latency ([a36b5b3](https://github.com/brandonocasey/rom-weaver/commit/a36b5b383512622efd5e15c769834053aa4264a1))


### Reverts

* **ci:** drop the Windows Rust toolchain cache ([#56](https://github.com/brandonocasey/rom-weaver/issues/56)) ([#58](https://github.com/brandonocasey/rom-weaver/issues/58)) ([9cc557a](https://github.com/brandonocasey/rom-weaver/commit/9cc557a49036cd3c72d5f475ed788e880012be94))
* **nod:** remove split codec gates ([2490c37](https://github.com/brandonocasey/rom-weaver/commit/2490c3721b781bf1c9ebfc38d47a7863ee14b388))
* **react:** drop pinned mobile output step ([ffa5371](https://github.com/brandonocasey/rom-weaver/commit/ffa53717eeaa4e3092c0c14fa54763ee21267a5d))


### Code Refactoring

* **cli:** unify arg structs, filter enum, expect/assume tokens ([f2ccf9e](https://github.com/brandonocasey/rom-weaver/commit/f2ccf9e55472715f593f1fe6e6b66b1c588dedbc))
* **webapp:** rename workerThreads to threads ([443604f](https://github.com/brandonocasey/rom-weaver/commit/443604fe8f1cb98a3ac68c154955464e089c42e4))


### Continuous Integration

* **release:** build releases as drafts so immutability works ([#44](https://github.com/brandonocasey/rom-weaver/issues/44)) ([30478f6](https://github.com/brandonocasey/rom-weaver/commit/30478f60e397c703f560514f4f4e0a70f04a3f76))

## [0.6.2](https://github.com/brandonocasey/rom-weaver/compare/v0.6.1...v0.6.2) (2026-07-21)


### ⚠ BREAKING CHANGES

* **bundle:** reset bundle format to v1
* **cli:** unify arg structs, filter enum, expect/assume tokens
* **webapp:** the React form components' workerThreads prop is now threads.
* rename manifests to bundles

### Features

* **app:** basis-aware chain verification at apply time ([c50fc06](https://github.com/brandonocasey/rom-weaver/commit/c50fc06de47821cee388080a522b3de9c972c1fb))
* **app:** detect bundles by content not filename ([fda5e2f](https://github.com/brandonocasey/rom-weaver/commit/fda5e2f4f728ceea4df1db1098f0490cc4194e35))
* **app:** per-patch basis field in the bundle schema (v2) ([18ac390](https://github.com/brandonocasey/rom-weaver/commit/18ac390b444d91242808af44c2473d41160c7a68))
* **app:** verification planner + patch-validate --plan ([c53d073](https://github.com/brandonocasey/rom-weaver/commit/c53d073ca02f8111d5d925ddbe32df4b4abae8f0))
* **bundle:** preserve metadata on replacement ([a69cf5e](https://github.com/brandonocasey/rom-weaver/commit/a69cf5e97676568e859a862b82c24fafb2ca072f))
* **bundle:** reset bundle format to v1 ([91abe6f](https://github.com/brandonocasey/rom-weaver/commit/91abe6fcca8e424dbc833abcabece54bae19c6f9))
* **cargo:** publish workspace crates ([92135f9](https://github.com/brandonocasey/rom-weaver/commit/92135f9a9da456038eb026e591fe3b042b8a1018))
* **ci:** add pull request preview deployments ([5386f6f](https://github.com/brandonocasey/rom-weaver/commit/5386f6fdf16163de06e48542b051a7e675bcf63f))
* **ci:** cascade webapp deploys down the channel ladder ([521e696](https://github.com/brandonocasey/rom-weaver/commit/521e6960d272efb89bc8d4dbc967885af115e67b))
* **cli:** accept '-' stdin input for checksum and probe ([aedb4cc](https://github.com/brandonocasey/rom-weaver/commit/aedb4ccd78ebafb6053651b085e314d62e44a013))
* **cli:** add --color/--no-color, completions, unify entry ([b88bfba](https://github.com/brandonocasey/rom-weaver/commit/b88bfba5298f3e53e352887b516b3bf3c3f5f583))
* **cli:** add configurable log levels ([13a7775](https://github.com/brandonocasey/rom-weaver/commit/13a77754bfb02fbb621752bfaa1aac2ae3e06950))
* **cli:** add dependency trace flag ([a98891f](https://github.com/brandonocasey/rom-weaver/commit/a98891ffa5f0d32943267c8cb42bc5a94fdc8d50))
* **cli:** add prebuilt install methods ([23a2197](https://github.com/brandonocasey/rom-weaver/commit/23a2197ed6b848d85e1bfec3cf3cda96fcf62c17))
* **cli:** add weave alias for patch apply ([4653c0e](https://github.com/brandonocasey/rom-weaver/commit/4653c0e02102b94830bade3ec515b1529d12d9d4))
* **cli:** auto-select disc patch track ([c5557dd](https://github.com/brandonocasey/rom-weaver/commit/c5557ddcae1673f69412ff7802a255855b174cc5))
* **cli:** preflight input and output access ([f757fd9](https://github.com/brandonocasey/rom-weaver/commit/f757fd9bbd8780f1353af1b4232b4f35ecb3ea96))
* **cli:** publish native npm packages ([18544a2](https://github.com/brandonocasey/rom-weaver/commit/18544a27b36306b21a74711c4ab5f40c1d30e204))
* **cli:** unify bundle with apply + schema authoring ([6c088a0](https://github.com/brandonocasey/rom-weaver/commit/6c088a06e64c3a0f5aca53bc4e2dca91292c8339))
* **core:** granular patch check scopes ([636c796](https://github.com/brandonocasey/rom-weaver/commit/636c796e6f9828d2b68c1e92f58c1baa9aa9ba7a))
* **core:** name the path an i/o failure blames ([f442b29](https://github.com/brandonocasey/rom-weaver/commit/f442b29708d9271d4997bb29e7d2c49e4a875317))
* **docker:** publish major series tag from 1.0.0 on ([1bed0f0](https://github.com/brandonocasey/rom-weaver/commit/1bed0f02a7323f335ef9152338b4c5a499f4b309))
* **manifest:** reuse staged export sources ([4836b8d](https://github.com/brandonocasey/rom-weaver/commit/4836b8d08b8ab717c6c7a5c9ed35461d24c4bfa4))
* **patch:** add editable patch version/author metadata ([a3598e2](https://github.com/brandonocasey/rom-weaver/commit/a3598e23286d093801adb3b34bb47a6e67172c49))
* **patch:** add format-aware preflight ([57c56ba](https://github.com/brandonocasey/rom-weaver/commit/57c56ba5e31b8863e30f4369da4ecb19352d0322))
* **patches:** add typed Solid metadata ([a6bfa29](https://github.com/brandonocasey/rom-weaver/commit/a6bfa29b5c20d23a8acadf2ad33b1440c9e23d97))
* **patches:** auto-detect N64 byte order ([0dc3afd](https://github.com/brandonocasey/rom-weaver/commit/0dc3afdbf735a4926513c1e898d9de9084e78a37))
* **patches:** report normalized whole-file endpoint metadata ([ce4bf9f](https://github.com/brandonocasey/rom-weaver/commit/ce4bf9fc5a0f3a7a4306d758213e7a8e7e7ca4bc))
* **prototype:** add ROM edge cases ([f70e9dc](https://github.com/brandonocasey/rom-weaver/commit/f70e9dcb6fb9ed03d518e4a84fb1ad13d49a5896))
* **prototype:** explore patch layout ([f883ddf](https://github.com/brandonocasey/rom-weaver/commit/f883ddfef47838355a62d242e847afa649e34bfe))
* **react:** add guarded page reset ([889c217](https://github.com/brandonocasey/rom-weaver/commit/889c21741c43bf6067038e90ebeac39e4d0d7337))
* **react:** add host OPFS ingest ([1576031](https://github.com/brandonocasey/rom-weaver/commit/1576031c42fba1ef0747f87b09f9349657fc9281))
* **react:** add license attribution to settings dialog ([c028a0b](https://github.com/brandonocasey/rom-weaver/commit/c028a0b6454b213bc4ee59cfba0f651a4c6efccf))
* **react:** add mobile-forward webapp ([f75cbc6](https://github.com/brandonocasey/rom-weaver/commit/f75cbc6b3ca3d649dc91428a51a6d3baa864b6e0))
* **react:** add ppf undo tools workflow ([83c2691](https://github.com/brandonocasey/rom-weaver/commit/83c269171177c88b38e5614dd9686e960405f2c8))
* **react:** animate input identification ([b52a3b4](https://github.com/brandonocasey/rom-weaver/commit/b52a3b499f76ef7fdea181f84bab055268bb99de))
* **react:** author basis select + basis frozen into bundle exports ([d910b63](https://github.com/brandonocasey/rom-weaver/commit/d910b63195deb48833d8cb955cd5eb65c3240a62))
* **react:** bundle-edit mode gates authoring behind an explicit editor ([78dbf07](https://github.com/brandonocasey/rom-weaver/commit/78dbf07c3c0751c0ef879bbb5f3105c05b7b3b47))
* **react:** bytes field in patch verification and slotted expected-rom look ([c13a95c](https://github.com/brandonocasey/rom-weaver/commit/c13a95c9241b872349dae7765acefe8ffc80c8db))
* **react:** chain verdict chips + one-click order fix ([eb5e0e0](https://github.com/brandonocasey/rom-weaver/commit/eb5e0e08d7f3c7413037221d6c82428985aaeb85))
* **react:** content-probe non-canonical bundle json on drop ([19c3b79](https://github.com/brandonocasey/rom-weaver/commit/19c3b7913580881d8af1389137c7e5845e2d8849))
* **react:** edit patch name and description inline on the card in bundle-edit mode ([e3983e8](https://github.com/brandonocasey/rom-weaver/commit/e3983e8325f4c09463efff0d1907342130e58b73))
* **react:** empty-state landing hero ([e78d66a](https://github.com/brandonocasey/rom-weaver/commit/e78d66a80de792c3e0e38c7cbcd435de51b5dbff))
* **react:** fell-line drop-zone hero ([0099b8b](https://github.com/brandonocasey/rom-weaver/commit/0099b8bf3bc87613e84362b34f4b5170dc5149cd))
* **react:** fluid rhythm tokens across viewports ([8292eba](https://github.com/brandonocasey/rom-weaver/commit/8292eba841251a9cc7010191018172d9f8a6b8b5))
* **react:** format-aware bundle export action label ([a8ec95a](https://github.com/brandonocasey/rom-weaver/commit/a8ec95a6ae9fc588d5ee6727bac59d41a6202432))
* **react:** gate beta workflow navigation ([d9a181a](https://github.com/brandonocasey/rom-weaver/commit/d9a181a866427920fe483e221fa230a0f31ae70e))
* **react:** improve patch reorder controls ([017affa](https://github.com/brandonocasey/rom-weaver/commit/017affa71006314052a5e566ebba6af8410a8cd4))
* **react:** label apply timing and manifest export progress ([bbe8adc](https://github.com/brandonocasey/rom-weaver/commit/bbe8adc684ecaf39f37fc3dc207709710fc02eff))
* **react:** localize chain verification chrome + disc-track actuals fix ([3a92e34](https://github.com/brandonocasey/rom-weaver/commit/3a92e3461e1a62f10d7bda5c28b17e824ec99256))
* **react:** log startup config ([aca0ac5](https://github.com/brandonocasey/rom-weaver/commit/aca0ac55aa4d3a94909f47be81333094ec118392))
* **react:** make manifest export opt-in ([9b3fa3a](https://github.com/brandonocasey/rom-weaver/commit/9b3fa3a4b5dd5e98d84981ea77a13237758ff435))
* **react:** make manifest exports re-downloadable ([0ca013f](https://github.com/brandonocasey/rom-weaver/commit/0ca013fd6525a8769b2a475a89119a509f495799))
* **react:** mark rom rows from the chain-input patch's own checks ([a440db1](https://github.com/brandonocasey/rom-weaver/commit/a440db1914d2bb73b2d211af3461a5aca69b8346))
* **react:** masthead tool labels on wide screens ([637048d](https://github.com/brandonocasey/rom-weaver/commit/637048d32fb523f5e47b9a88b6a4af45f02a8cb3))
* **react:** morph hero into add-row on bench fill ([dfbcf33](https://github.com/brandonocasey/rom-weaver/commit/dfbcf3314272e614f9aefc2e5de11f759ebcc713))
* **react:** move patch card actions into a three-dot menu ([241b069](https://github.com/brandonocasey/rom-weaver/commit/241b06929127a7855819d770eabda69415fd1daf))
* **react:** patch card name, description, and extract polish ([221a7a7](https://github.com/brandonocasey/rom-weaver/commit/221a7a71590c2c925cf64bde606f657a87cdf67a))
* **react:** pin output step and slim dock on mobile ([143ac41](https://github.com/brandonocasey/rom-weaver/commit/143ac412b9ce205a56dd17db87aa28541f0ef11d))
* **react:** plan-driven output verification line ([33fc898](https://github.com/brandonocasey/rom-weaver/commit/33fc89824091ed6764830be1b5937de03fffa979))
* **react:** plan-fed ROM Expected group + base-conflict notice ([e03b363](https://github.com/brandonocasey/rom-weaver/commit/e03b363771a3c8decc568e38d1142ac01b8273f7))
* **react:** plan-mode chain validation ([0ec8365](https://github.com/brandonocasey/rom-weaver/commit/0ec8365b27ea237e8d0ab00607353195ff94bca0))
* **react:** refine responsive apply workflow ([92fd5b3](https://github.com/brandonocasey/rom-weaver/commit/92fd5b3b8840870a3d6be9ff86fef6c136e08e45))
* **react:** remove report-issue button from log dialog ([2a6630d](https://github.com/brandonocasey/rom-weaver/commit/2a6630d1f49819fdd07ce311a53193aaf343b36e))
* **react:** rename apply workflow to weave ([bd22716](https://github.com/brandonocasey/rom-weaver/commit/bd22716bfa6c9a5cb486cd633d72c83c2a39d8af))
* **react:** rename the apply tab to weave with bundle-forward hero copy ([24aa367](https://github.com/brandonocasey/rom-weaver/commit/24aa36780dea3f2f204661410f869b4fc7f06d30))
* **react:** show bundle package as apply options readout ([e24b0a3](https://github.com/brandonocasey/rom-weaver/commit/e24b0a3094ad1cc7d4400313ffbf5b1ebf95b810))
* **react:** show bundle package dropdown in output options synced to settings ([0a5a25b](https://github.com/brandonocasey/rom-weaver/commit/0a5a25b5672cc97a8df60cf4c95badf242880351))
* **react:** show card-like ghost steps on desktop ([0f3aef9](https://github.com/brandonocasey/rom-weaver/commit/0f3aef9a748e9920c404b8f6b8b3f1726cff3ea7))
* **react:** streamline input hero ([68aa4be](https://github.com/brandonocasey/rom-weaver/commit/68aa4bea3850976d78381bcd9d1d1fa5bc1ec5e1))
* **react:** structured fault well for failed patch validation ([b91e3ce](https://github.com/brandonocasey/rom-weaver/commit/b91e3ce8f9286e5b43c3cc89662364e8febcc780))
* **react:** two-column wide-bench layout ([c3db8cb](https://github.com/brandonocasey/rom-weaver/commit/c3db8cb89c1e140512fc1a1ea7c8be71a67fa5f7))
* **react:** unify header chrome and drop footer ([108abbb](https://github.com/brandonocasey/rom-weaver/commit/108abbb1c8545bd729143e68c000a0ecdcfd19ee))
* **react:** unify patch checks into one editable drawer, drop bundle-author mode ([00fa1fa](https://github.com/brandonocasey/rom-weaver/commit/00fa1fa4b28dd688556c1a5913ccc9b3643b1bc9))
* **react:** unify patch meta control slot ([05dd16b](https://github.com/brandonocasey/rom-weaver/commit/05dd16bdc012af797d8a455989e679f603f4db50))
* **react:** verify entered patch checks against the ROM ([53699a8](https://github.com/brandonocasey/rom-weaver/commit/53699a8150bd50b00142cc51c9ff5479e3af1eab))
* rename manifests to bundles ([d77b897](https://github.com/brandonocasey/rom-weaver/commit/d77b8971097f3fe74c76689283db206157e5887e))
* **wasm:** forward configurable log levels ([8dc45c2](https://github.com/brandonocasey/rom-weaver/commit/8dc45c223b8718b6c73e4a58cf6238ff4a8c1c10))
* **wasm:** raise linear memory ceiling to 4gib ([2ada45c](https://github.com/brandonocasey/rom-weaver/commit/2ada45c51a9111275dcbbc6327dfe7ec71c51c5c))
* **webapp:** add create sample assets ([#63](https://github.com/brandonocasey/rom-weaver/issues/63)) ([5843528](https://github.com/brandonocasey/rom-weaver/commit/5843528b840ae0eeb136c45dd3a2213ab1726608))
* **webapp:** add first weave demo ([fdf0b2e](https://github.com/brandonocasey/rom-weaver/commit/fdf0b2e3aa72c461d72a11eba25c6df5cbc16ee5))
* **webapp:** adopt renamed CLI arg wire fields ([3a350b7](https://github.com/brandonocasey/rom-weaver/commit/3a350b77b4e18464d6c13f0d6dedd85df425c59e))
* **webapp:** channel identity + selectable accent themes ([b0b510e](https://github.com/brandonocasey/rom-weaver/commit/b0b510ef486aca5746959e6c9baaefb260509263))
* **webapp:** clarify patch preflight ([10f84eb](https://github.com/brandonocasey/rom-weaver/commit/10f84eb6fbcfacaace9671678e9fd1ffe16f5a2a))
* **webapp:** improve patch selection dialog ([394b180](https://github.com/brandonocasey/rom-weaver/commit/394b180887a0ce48144fac8b43db067e9cb09e5a))
* **webapp:** re-dye the logo per accent and per-channel app icons ([e704e68](https://github.com/brandonocasey/rom-weaver/commit/e704e681fa988ad88fea0856385b7ddc371b8ef1))
* **webapp:** redirect www to the bare apex ([7175fe6](https://github.com/brandonocasey/rom-weaver/commit/7175fe6e0b6428d69c874919a9f1bc78195ad2f9))
* **webapp:** relabel donate link as tip ([c4aa94f](https://github.com/brandonocasey/rom-weaver/commit/c4aa94f836214b7919ec6894c3b322362c172e08))
* **webapp:** replace a patch from an archive ([a9e9049](https://github.com/brandonocasey/rom-weaver/commit/a9e9049cddffc13d3e1fecc638bd18cf503ba2e3))
* **webapp:** show accent colours as swatches, drop the channel URL override ([1aaf26b](https://github.com/brandonocasey/rom-weaver/commit/1aaf26b2d3f4bb19d5dbcbba8176f80cd3892a13))
* **webapp:** virtualize log dialog trace list ([4f34205](https://github.com/brandonocasey/rom-weaver/commit/4f3420583635310348982440bba78414c1c2aac9))
* **webapp:** warn on doubled output extension ([f1bea83](https://github.com/brandonocasey/rom-weaver/commit/f1bea83f8bd210593cac833eb8ad2c810eb394eb))


### Bug Fixes

* **app:** gate bundle entry outputChecks to chain-prefix selections ([567ed81](https://github.com/brandonocasey/rom-weaver/commit/567ed810f4548d3eb21bc5589c362350196b9702))
* **app:** verify no-evidence patches against base ([dd5668a](https://github.com/brandonocasey/rom-weaver/commit/dd5668a0aee7e7a15f819d77a03b33b62b99be2e))
* **browser:** stabilize workflow staging ([eba0510](https://github.com/brandonocasey/rom-weaver/commit/eba0510cb2874f10ddac67079a34f8d2ef8370ed))
* **bundle:** host schema $id on github pages ([e5be829](https://github.com/brandonocasey/rom-weaver/commit/e5be829b90a3ae91f97674f57825eb373ee892a6))
* **bundle:** point schema $id at rom-weaver.com ([4ada54f](https://github.com/brandonocasey/rom-weaver/commit/4ada54f39b3b3a9dd0abaeefc24719d7cf02f3eb))
* **cargo:** make workspace crates publishable ([#24](https://github.com/brandonocasey/rom-weaver/issues/24)) ([1b87942](https://github.com/brandonocasey/rom-weaver/commit/1b87942e00734c0caba0f5b6da79984f59682b27))
* **cargo:** restore xdvdfs dev-dependencies dropped by publish metadata ([8d75a39](https://github.com/brandonocasey/rom-weaver/commit/8d75a39892d2e392576a84d14e3a9338daae10a5))
* **chd:** bound split checksum workers ([2e95883](https://github.com/brandonocasey/rom-weaver/commit/2e9588368f8985bf5909c89b1b85454c88703711))
* **checksum:** corroborate snes copier header detection ([5a12cbe](https://github.com/brandonocasey/rom-weaver/commit/5a12cbe7daa76bb1ea2a4a4b5b495bc15c8a4bee))
* **ci:** drop --offline from third-party license metadata ([535299b](https://github.com/brandonocasey/rom-weaver/commit/535299bd0bff24197574506a729c300f6e7212c0))
* **ci:** let the Rust gate cancel with the run instead of failing ([#60](https://github.com/brandonocasey/rom-weaver/issues/60)) ([437353b](https://github.com/brandonocasey/rom-weaver/commit/437353b61dbe9dd3fa1e9f5feff46a4bc14e62f4))
* **ci:** match cloudflare already-exists error code 8000002 ([a990607](https://github.com/brandonocasey/rom-weaver/commit/a990607822db4ac395773590a6f18d63158b5e3a))
* **ci:** repair the pipeline from toolchain provisioning through e2e ([#13](https://github.com/brandonocasey/rom-weaver/issues/13)) ([670adab](https://github.com/brandonocasey/rom-weaver/commit/670adabbe297fe97050d8b1282df12b4f7dfcf26))
* **ci:** unbreak npm ci and the release workflow's pre-checkout gh calls ([#31](https://github.com/brandonocasey/rom-weaver/issues/31)) ([e945c2a](https://github.com/brandonocasey/rom-weaver/commit/e945c2abcb5822f4149720cf617b5e53560d4beb))
* **cli:** align smoke and man packaging ([4a1ab01](https://github.com/brandonocasey/rom-weaver/commit/4a1ab0169dca3aea826063e9ada45cbdfebe5726))
* **cli:** migrate remaining wasm payloads, scripts, and expect/assume edges ([4ad7de3](https://github.com/brandonocasey/rom-weaver/commit/4ad7de386a480fc7a50493d83d08a85bf1e5ba19))
* **cli:** reject patch output aliases ([d4cf798](https://github.com/brandonocasey/rom-weaver/commit/d4cf798b6e1d71dc2750cd675af180b7b5e8357d))
* **cli:** silence bundle context warning ([7b53012](https://github.com/brandonocasey/rom-weaver/commit/7b53012a95ffdda842668f0077ad35a34aaf8cc5))
* **cli:** update user-facing strings that named removed flags ([5a9e7e2](https://github.com/brandonocasey/rom-weaver/commit/5a9e7e2bf165fac677934c5dd277093b82111375))
* **config:** exclude vendored rust from fmt gate ([9f38de5](https://github.com/brandonocasey/rom-weaver/commit/9f38de516089297565e78a52af0f02845240fec8))
* **containers:** make extraction transactional ([abf0c6e](https://github.com/brandonocasey/rom-weaver/commit/abf0c6e10c6bd0542935337f512031d654c88ef8))
* **core:** report compression worker panics ([ba2d92d](https://github.com/brandonocasey/rom-weaver/commit/ba2d92d2aab783b2a432735467f19b8daf125238))
* **deps:** restore vendor submodule gitlinks ([6c737be](https://github.com/brandonocasey/rom-weaver/commit/6c737be0f3efe28be79086b9c3f62e8d9d3364f4))
* **docker:** let the CLI image run as any --user ([7d01bec](https://github.com/brandonocasey/rom-weaver/commit/7d01beccef74ae0cf6ca790755fe4b0a9340d4a2))
* **docker:** make the build caches actually cache ([#46](https://github.com/brandonocasey/rom-weaver/issues/46)) ([c0f913b](https://github.com/brandonocasey/rom-weaver/commit/c0f913b129bed0c3be8140d4c3e5b6c69c893795))
* **docker:** set pipefail for piped builder RUNs ([e42bc80](https://github.com/brandonocasey/rom-weaver/commit/e42bc80b1d8e17b51093720956eb7aa051bbef6a))
* **docs:** stop doctoc rewriting non-markdown files ([e3f09b2](https://github.com/brandonocasey/rom-weaver/commit/e3f09b2cf2d12f40c2b337ba923a87280d4ab0be))
* **e2e:** pass inputs with explicit flags ([5c58a6c](https://github.com/brandonocasey/rom-weaver/commit/5c58a6cf1ccee2f8ecb492520f2392a549ff6f4c))
* **gdrom:** harden ISO writer layout ([e4b34cd](https://github.com/brandonocasey/rom-weaver/commit/e4b34cd5843b434fc9efd5c4c38c5ec4211a7572))
* **libarchive:** relay 7z LZMA2 MT progress while a drain waits on a worker ([#61](https://github.com/brandonocasey/rom-weaver/issues/61)) ([2dd0011](https://github.com/brandonocasey/rom-weaver/commit/2dd0011c6f157fb4805f1b85e036dd85e801e8a0))
* **metadata:** normalize author name ([2464b90](https://github.com/brandonocasey/rom-weaver/commit/2464b905a72a68c4a3ff556da1e670c54e54cc8f))
* **nod:** resync vendored fork with upstream, dropping read-on-main ([3b982cf](https://github.com/brandonocasey/rom-weaver/commit/3b982cfbcc0af1148a2b6ef054307a84af9465d4))
* **prototype:** refine narrow layout ([73e3605](https://github.com/brandonocasey/rom-weaver/commit/73e360536cd4955de3fa4f0f3e86688dc25ef9de))
* **pwa:** serialize COEP mode hydration ([2d25aeb](https://github.com/brandonocasey/rom-weaver/commit/2d25aebd81ea60d469977a6bb6b5a7c7a864e238))
* **react:** align footer and theme icon ([21bdb22](https://github.com/brandonocasey/rom-weaver/commit/21bdb22ca003da9fdb477e0886db418dc599b2a5))
* **react:** anchor update banner to measured dock height ([440839a](https://github.com/brandonocasey/rom-weaver/commit/440839a2ee26f58fc458546b73082a26188dbe79))
* **react:** avoid dead iOS save fallback ([aac1aea](https://github.com/brandonocasey/rom-weaver/commit/aac1aea1984dab3fad75db3b1cb944b05283c774))
* **react:** clarify empty workflow motion ([53ba085](https://github.com/brandonocasey/rom-weaver/commit/53ba08501d21535b68de97217510d4a2051039f4))
* **react:** clarify output header mode ([c52cb5d](https://github.com/brandonocasey/rom-weaver/commit/c52cb5d7de3da274117c4903f0a6a541e86c0509))
* **react:** cluster mobile masthead tools, 44px touch targets ([a814786](https://github.com/brandonocasey/rom-weaver/commit/a81478602ae3b1d29f4e95ee1ae163fc6c3de4a0))
* **react:** commit pointer reorders reliably ([c711442](https://github.com/brandonocasey/rom-weaver/commit/c7114429786fe3c1f00584bae55b0e75d020de83))
* **react:** drop empty patch options drawers outside bundle-edit mode ([cebc6a4](https://github.com/brandonocasey/rom-weaver/commit/cebc6a43b0324f394f5dcd56a8f5e00b98d4077e))
* **react:** fall back to a generic drop-input label ([fac1399](https://github.com/brandonocasey/rom-weaver/commit/fac13992d0022102b0a54e2dbbe80cec063027d1))
* **react:** fit label and hash on one line at 300px ([bca426c](https://github.com/brandonocasey/rom-weaver/commit/bca426cb3b07e9b4160ed7f9e9b9efd3211cd6fd))
* **react:** flatten hero drop-zone crossfade on tab switch ([b2f4785](https://github.com/brandonocasey/rom-weaver/commit/b2f4785b68aa0e77826caeca5b1346a65b56ed82))
* **react:** gate nested chd split ([67db530](https://github.com/brandonocasey/rom-weaver/commit/67db530ba006c8d931658da41c91ef5dad34f1c5))
* **react:** harden runner lifecycle ([e66bddc](https://github.com/brandonocasey/rom-weaver/commit/e66bddc78c03fd8a9a5a6792fa1ad6fdaf21539f))
* **react:** header pin on the meta line, themed check add/remove, edits re-verify ([4dd65fc](https://github.com/brandonocasey/rom-weaver/commit/4dd65fcab94cf0645118f2f01fd9a674f05e0c91))
* **react:** hide internal operations scratch dir from surfaced paths ([b6621b8](https://github.com/brandonocasey/rom-weaver/commit/b6621b8a579727aba89497757c360f29020ac2f1))
* **react:** hold long hashes to one line ([c0578f8](https://github.com/brandonocasey/rom-weaver/commit/c0578f8ea5fc7d14a230257aa908ff9cbca8ef52))
* **react:** inset checks chip and hint from frame ([163d786](https://github.com/brandonocasey/rom-weaver/commit/163d786eb936626dd8c504f10685221303ce2f02))
* **react:** integrate tools input hero ([473ccc6](https://github.com/brandonocasey/rom-weaver/commit/473ccc67e3da03d0a921699c81c0904eae6b0ee5))
* **react:** isolate ios wasm workers ([46538f4](https://github.com/brandonocasey/rom-weaver/commit/46538f41eb4da37e22ed84e031e3491f414daf32))
* **react:** isolate runtime output lifetimes ([3b8faae](https://github.com/brandonocasey/rom-weaver/commit/3b8faaed3556aeaf98bf4cb1f98fd38c94b413b0))
* **react:** keep help popovers visible ([3293019](https://github.com/brandonocasey/rom-weaver/commit/329301905af585f045edcd8d548d9bb26766ffba))
* **react:** keep mobile update toast in flow ([652ed93](https://github.com/brandonocasey/rom-weaver/commit/652ed93d4eee72fabb732dcb2e37b0f605232fc5))
* **react:** keep staged patch names visible ([4edde8f](https://github.com/brandonocasey/rom-weaver/commit/4edde8fd7dda169b2340fb7288f5bd5b8ac53858))
* **react:** label bundle action format ([961c9db](https://github.com/brandonocasey/rom-weaver/commit/961c9db1a81256ef5bf6ecfefbcb90835cf48a88))
* **react:** ladder down configured shared-memory max ([78477c1](https://github.com/brandonocasey/rom-weaver/commit/78477c18c3c36fd6f6f88a3cf7e28707858db0b7))
* **react:** limit quota error context ([25acbc0](https://github.com/brandonocasey/rom-weaver/commit/25acbc032af3d979a32956b3caf90bb73050ee4a))
* **react:** make mobile footer full width ([203eeec](https://github.com/brandonocasey/rom-weaver/commit/203eeecd0031102f5342933c82cd8a13b1a35b5e))
* **react:** match paired BYTES check seam to row edges ([6dd6904](https://github.com/brandonocasey/rom-weaver/commit/6dd690436e028f601fd675998b66bfe2e7c2e995))
* **react:** meet WCAG 2.2 target-size + contrast in patch UI ([366ced3](https://github.com/brandonocasey/rom-weaver/commit/366ced3b8a8e1e8167504bd5d6ac16c89eb0fb89))
* **react:** move mobile nav to masthead ([cf21be1](https://github.com/brandonocasey/rom-weaver/commit/cf21be1b6979e6267786b6998505b9d4d07b7f7e))
* **react:** move Select all toolbar to bottom of patch-select modal ([07c52f3](https://github.com/brandonocasey/rom-weaver/commit/07c52f3f9055c27f72319ac7f1d140892448f367))
* **react:** own OPFS-backed source lifetimes ([51ad4f5](https://github.com/brandonocasey/rom-weaver/commit/51ad4f55a76851f8884e262833cc54d164ed2959))
* **react:** pair short expected-rom check rows like the resolved card ([bfa7f40](https://github.com/brandonocasey/rom-weaver/commit/bfa7f4099520add533c51f348a2096274de2f6a2))
* **react:** polish pinned output step and output-name alignment ([a7d3267](https://github.com/brandonocasey/rom-weaver/commit/a7d326752b9201ec1d469a021432a27ddca98535))
* **react:** preserve staged source identity ([7861299](https://github.com/brandonocasey/rom-weaver/commit/7861299a2a4b3e6029fabdc55d3f33a95cc8737a))
* **react:** prevent mobile footer overflow ([bcc74f7](https://github.com/brandonocasey/rom-weaver/commit/bcc74f7dfba05170c90efe70644988ef2292ba75))
* **react:** reconcile strict lint rebase ([367ae8b](https://github.com/brandonocasey/rom-weaver/commit/367ae8ba6de1ce99708862fc1550f06d4bb2c2d2))
* **react:** recover dropped files without directory entries ([e4613d8](https://github.com/brandonocasey/rom-weaver/commit/e4613d85c09a9a1485e9ed35b9158a3a4ba46840))
* **react:** refine log button and level labels ([886606f](https://github.com/brandonocasey/rom-weaver/commit/886606f82cf22adb20cb0249d08c9c6c72490958))
* **react:** rename output for enabled patches ([467f96e](https://github.com/brandonocasey/rom-weaver/commit/467f96e9a39c6a6adb06a6683d75f34f4063e2ec))
* **react:** report active extraction time ([99d5400](https://github.com/brandonocasey/rom-weaver/commit/99d5400ef31fe18e96f7aa7106803082983e7c76))
* **react:** reveal workflows during staging ([5fe2e4a](https://github.com/brandonocasey/rom-weaver/commit/5fe2e4acbc7ca28c2c824afbfc6cb28e82c14da9))
* **react:** satisfy biome defaults ([73c916b](https://github.com/brandonocasey/rom-weaver/commit/73c916b7f6eea0575012193441cbec912ad0e2c9))
* **react:** satisfy strict lint checks ([b0fb057](https://github.com/brandonocasey/rom-weaver/commit/b0fb05736c8f3dd54d76653013796207b6aa6fcc))
* **react:** serialize apply drop routing ([1f4f008](https://github.com/brandonocasey/rom-weaver/commit/1f4f008970ea9e3959e2e8d13fe9bdce2711bf73))
* **react:** share the url hash between the tab router and bundle-edit mode ([881462e](https://github.com/brandonocasey/rom-weaver/commit/881462e9b52e1b34c5f00c80020b012311926d71))
* **react:** sharpen weave hero copy to decompressed-rom + download framing ([0c5df9e](https://github.com/brandonocasey/rom-weaver/commit/0c5df9e547a553f78fa2fca52866e1622b302b17))
* **react:** shorten build version display ([baac954](https://github.com/brandonocasey/rom-weaver/commit/baac954c707ccaba15858e290128fbd1813d0b85))
* **react:** show extract chain for bundle inputs ([29297e8](https://github.com/brandonocasey/rom-weaver/commit/29297e874c2872a090802fdbd3fbff9cb021af77))
* **react:** stabilize browser input staging ([089c81c](https://github.com/brandonocasey/rom-weaver/commit/089c81ce711bba20792769dacce05ae10af7992d))
* **react:** stop ios lag and view-transition flicker ([5b5b6fb](https://github.com/brandonocasey/rom-weaver/commit/5b5b6fbb2c2342b5c8899d6d69c042c03989293a))
* **react:** stop wiping shared OPFS storage ([2dcad83](https://github.com/brandonocasey/rom-weaver/commit/2dcad8380475765b34de6e4d2729595a6fb15bd5))
* **react:** strip operations scratch dir from patch selection breadcrumbs ([d0f024e](https://github.com/brandonocasey/rom-weaver/commit/d0f024e49bb903b3dd50da3c55ba073dc5713aab))
* **react:** unify check-value sizing, hold one line at 300px ([62afeff](https://github.com/brandonocasey/rom-weaver/commit/62afeff800e2ea7f9d6693e68709fd9cc990dbda))
* **react:** unify form control text size on ios ([a78e69e](https://github.com/brandonocasey/rom-weaver/commit/a78e69e72c86823ca4b3cc44cd2ed804140ce3db))
* **react:** update project links ([1b0c597](https://github.com/brandonocasey/rom-weaver/commit/1b0c5978876e3a25f4568d2a6f934efbb27abea2))
* **react:** use server.ws for vite hmr options ([3a4d11b](https://github.com/brandonocasey/rom-weaver/commit/3a4d11b6f99e294848a59169fe663b83c1f2f8a5))
* **react:** widen single patch card ([34233f0](https://github.com/brandonocasey/rom-weaver/commit/34233f03cbf396320232188b143ed358d2594dad))
* **release:** aggregate prerelease changelogs ([#22](https://github.com/brandonocasey/rom-weaver/issues/22)) ([421618f](https://github.com/brandonocasey/rom-weaver/commit/421618f8df984ce87baf8f3d46c47a0bf1947821))
* **release:** keep prereleases off latest for npm and docker ([651c1ac](https://github.com/brandonocasey/rom-weaver/commit/651c1ac78c066a4f9607eef7891dcd6dc073a35d))
* **release:** name the prerelease channel beta everywhere ([401c105](https://github.com/brandonocasey/rom-weaver/commit/401c105312c80b75180cc7b3f51952cb5ac951e3))
* resolve open CodeQL security alerts ([#29](https://github.com/brandonocasey/rom-weaver/issues/29)) ([43f49fd](https://github.com/brandonocasey/rom-weaver/commit/43f49fde351149c8f201f426754717c2152dadbf))
* **rust:** remove lint suppression debt ([6064640](https://github.com/brandonocasey/rom-weaver/commit/6064640cc3e216bca51a28323b3c6de5ba62d733))
* **test:** isolate browser test files ([b1313e8](https://github.com/brandonocasey/rom-weaver/commit/b1313e829add0ec7433778e9252789cd35c422eb))
* **typegen:** retain ppf undo exports ([88c36aa](https://github.com/brandonocasey/rom-weaver/commit/88c36aa1dcdb3d63eeec0791e3c906cfb940784f))
* **vendor:** repair vendored test targets exposed by workspace membership ([12c6b91](https://github.com/brandonocasey/rom-weaver/commit/12c6b91f1d06f4582b8cc22c5f5bba9d64046ec3))
* **wasm:** add multi-select host import ([c624824](https://github.com/brandonocasey/rom-weaver/commit/c6248245b4d3a065c5ec17f7215efdefaba7a1c9))
* **webapp:** align log header controls ([6e5ae23](https://github.com/brandonocasey/rom-weaver/commit/6e5ae2350be5e9d7f2bd17edc2d99647227d93ac))
* **webapp:** cancel pending-drop timers on unmount ([#49](https://github.com/brandonocasey/rom-weaver/issues/49)) ([aba587d](https://github.com/brandonocasey/rom-weaver/commit/aba587d0e1541d8da5722740ecfa4d37748a31fa))
* **webapp:** compress the generated service worker ([abfb014](https://github.com/brandonocasey/rom-weaver/commit/abfb0149084d68d565201509b8471e864236065d))
* **webapp:** derive nested thread worker URL from the worker's own script ([#30](https://github.com/brandonocasey/rom-weaver/issues/30)) ([e04e8fd](https://github.com/brandonocasey/rom-weaver/commit/e04e8fd2e6ebc1e2d9c1dea36b73c7a22bbe1d55))
* **webapp:** drop CNAME from the static asset copy list ([3e0ab2e](https://github.com/brandonocasey/rom-weaver/commit/3e0ab2e75bd92022998f8d42f542b949bccc0d60))
* **webapp:** emit gzip siblings alongside brotli ([5fd2e07](https://github.com/brandonocasey/rom-weaver/commit/5fd2e07db1e33800614429de6193c9e6e3e716b9))
* **webapp:** group discs during staging ([c583163](https://github.com/brandonocasey/rom-weaver/commit/c583163a89d7a051984e43052ecd0edc3289d6f5))
* **webapp:** keep chained patch verdicts through readiness ([0825c43](https://github.com/brandonocasey/rom-weaver/commit/0825c43e835bba48b272e2781238a19560be997f))
* **webapp:** keep log actions right aligned ([5b80433](https://github.com/brandonocasey/rom-weaver/commit/5b80433ea55d64316c4e038f5dad67628f30e552))
* **webapp:** keep progress cancel off the bar on phones ([334e703](https://github.com/brandonocasey/rom-weaver/commit/334e7033d532c8253b8fa9df16a66ca206f7c891))
* **webapp:** move disc checksum timing ([3a957ad](https://github.com/brandonocasey/rom-weaver/commit/3a957adf6fe5d19952513ba8ec2cff793b988da4))
* **webapp:** patch brace-expansion DoS advisories ([e7be870](https://github.com/brandonocasey/rom-weaver/commit/e7be87020f941bf6379502b0d2ddb2879517bf9d))
* **webapp:** preserve patchless output extension ([82ddaf9](https://github.com/brandonocasey/rom-weaver/commit/82ddaf92fbb769a8c506b7356257b8a792224e74))
* **webapp:** preserve staging fallbacks ([37c7847](https://github.com/brandonocasey/rom-weaver/commit/37c7847b7fd7abccfd1b114c0fd7afe8436dd3ae))
* **webapp:** prevent duplicate validation ([c2d4326](https://github.com/brandonocasey/rom-weaver/commit/c2d43264cf857a7508d90591fe96100546b8e875))
* **webapp:** regenerate first-weave sample at bundle v1 ([f7948b0](https://github.com/brandonocasey/rom-weaver/commit/f7948b009bacb08d71bac841db5138e6b82d5549))
* **webapp:** restore Create tab label ([1219dbe](https://github.com/brandonocasey/rom-weaver/commit/1219dbe39a73298e423cbc7b44c6817881824985))
* **webapp:** retire stale download when new files are dropped ([bc83d2f](https://github.com/brandonocasey/rom-weaver/commit/bc83d2fe63ce13051140398587793e4ea92e1eb7))
* **webapp:** retry OPFS removal while a handle is closing ([59644dc](https://github.com/brandonocasey/rom-weaver/commit/59644dc2d657fc6c290845866ebfb2cd453d9060))
* **webapp:** settle bundle verification ([fa57fa9](https://github.com/brandonocasey/rom-weaver/commit/fa57fa98cdda27c1bb8ac46be270039f78bb167c))
* **webapp:** show extracted files in drawer ([5b41a02](https://github.com/brandonocasey/rom-weaver/commit/5b41a0289724554903e22f31f16a115e8a3b551d))
* **webapp:** stack create sources and seat the swap hinge ([b5788ca](https://github.com/brandonocasey/rom-weaver/commit/b5788cad01d2d054873ee188afb08ee69a7049df))
* **webapp:** trace page-wide file drops ([8c68498](https://github.com/brandonocasey/rom-weaver/commit/8c68498a8450f393457121fa7a46e72b0ed15370))


### Performance Improvements

* **app:** batch independent patch validation into one wasm call ([c5a7063](https://github.com/brandonocasey/rom-weaver/commit/c5a7063a354a5876aa774cc34832ea1dd2ad46c1))
* **app:** skip container probe cascade for identified patch entries ([da5bd83](https://github.com/brandonocasey/rom-weaver/commit/da5bd8333f0fc65fa4c3f9cb280ee012de5a4c4c))
* **ci:** cache nightly wasm artifact ([3d8c290](https://github.com/brandonocasey/rom-weaver/commit/3d8c2900a632608bfb334fccddedaecacc682300))
* **ci:** shorten required workflow path ([7512274](https://github.com/brandonocasey/rom-weaver/commit/7512274f7805089d23610b960a3b12b608854854))
* **ci:** split macOS and webapp jobs off the critical path ([#62](https://github.com/brandonocasey/rom-weaver/issues/62)) ([ff4fa53](https://github.com/brandonocasey/rom-weaver/commit/ff4fa5338922a4924156623dacb920fd65d13a31))
* **core:** cache shared file blocks ([734df40](https://github.com/brandonocasey/rom-weaver/commit/734df40a1406f942aece88f006e56151b59e3054))
* **react:** defer mobile runner eviction until work drains ([d60f4ac](https://github.com/brandonocasey/rom-weaver/commit/d60f4ac2b2b05afc8bffce9686e8e05996e125c0))
* **react:** release idle warmup runner ([d143018](https://github.com/brandonocasey/rom-weaver/commit/d1430186d070fd25ab2e91bb12c6b0b4a5a169b5))
* **react:** reuse warm wasm runner for light ops on apple mobile ([98f6dc8](https://github.com/brandonocasey/rom-weaver/commit/98f6dc8b0b0bb1314693499bf31007731ea154a2))
* **react:** skip deep validation for disabled patches ([48f8607](https://github.com/brandonocasey/rom-weaver/commit/48f86070c59b7219f2e4a5c1d1e14a8e8ad6db1a))
* **release:** reuse tested wasm artifact ([524ec78](https://github.com/brandonocasey/rom-weaver/commit/524ec78209425711a821674e56af32f2c259882a))
* **webapp:** re-stage only the swapped patch on replace ([1b8f550](https://github.com/brandonocasey/rom-weaver/commit/1b8f5502151315c1aa5599d6de4e215c5cab5641))
* **webapp:** reduce first-drop latency ([a36b5b3](https://github.com/brandonocasey/rom-weaver/commit/a36b5b383512622efd5e15c769834053aa4264a1))


### Reverts

* **ci:** drop the Windows Rust toolchain cache ([#56](https://github.com/brandonocasey/rom-weaver/issues/56)) ([#58](https://github.com/brandonocasey/rom-weaver/issues/58)) ([9cc557a](https://github.com/brandonocasey/rom-weaver/commit/9cc557a49036cd3c72d5f475ed788e880012be94))
* **nod:** remove split codec gates ([2490c37](https://github.com/brandonocasey/rom-weaver/commit/2490c3721b781bf1c9ebfc38d47a7863ee14b388))
* **react:** drop pinned mobile output step ([ffa5371](https://github.com/brandonocasey/rom-weaver/commit/ffa53717eeaa4e3092c0c14fa54763ee21267a5d))


### Code Refactoring

* **cli:** unify arg structs, filter enum, expect/assume tokens ([f2ccf9e](https://github.com/brandonocasey/rom-weaver/commit/f2ccf9e55472715f593f1fe6e6b66b1c588dedbc))
* **webapp:** rename workerThreads to threads ([443604f](https://github.com/brandonocasey/rom-weaver/commit/443604fe8f1cb98a3ac68c154955464e089c42e4))


### Continuous Integration

* **release:** build releases as drafts so immutability works ([#44](https://github.com/brandonocasey/rom-weaver/issues/44)) ([30478f6](https://github.com/brandonocasey/rom-weaver/commit/30478f60e397c703f560514f4f4e0a70f04a3f76))

## [0.6.1](https://github.com/brandonocasey/rom-weaver/compare/v0.6.0...v0.6.1) (2026-07-21)


### Features

* **ci:** cascade webapp deploys down the channel ladder ([521e696](https://github.com/brandonocasey/rom-weaver/commit/521e6960d272efb89bc8d4dbc967885af115e67b))


### Bug Fixes

* **docker:** make the build caches actually cache ([#46](https://github.com/brandonocasey/rom-weaver/issues/46)) ([c0f913b](https://github.com/brandonocasey/rom-weaver/commit/c0f913b129bed0c3be8140d4c3e5b6c69c893795))
* **webapp:** cancel pending-drop timers on unmount ([#49](https://github.com/brandonocasey/rom-weaver/issues/49)) ([aba587d](https://github.com/brandonocasey/rom-weaver/commit/aba587d0e1541d8da5722740ecfa4d37748a31fa))


### Continuous Integration

* **release:** build releases as drafts so immutability works ([#44](https://github.com/brandonocasey/rom-weaver/issues/44)) ([30478f6](https://github.com/brandonocasey/rom-weaver/commit/30478f60e397c703f560514f4f4e0a70f04a3f76))

## [0.6.0](https://github.com/brandonocasey/rom-weaver/compare/v0.5.0...v0.6.0) (2026-07-21)


### ⚠ BREAKING CHANGES

* **bundle:** reset bundle format to v1
* **cli:** unify arg structs, filter enum, expect/assume tokens
* **webapp:** the React form components' workerThreads prop is now threads.

### Features

* **app:** basis-aware chain verification at apply time ([c50fc06](https://github.com/brandonocasey/rom-weaver/commit/c50fc06de47821cee388080a522b3de9c972c1fb))
* **app:** per-patch basis field in the bundle schema (v2) ([18ac390](https://github.com/brandonocasey/rom-weaver/commit/18ac390b444d91242808af44c2473d41160c7a68))
* **app:** verification planner + patch-validate --plan ([c53d073](https://github.com/brandonocasey/rom-weaver/commit/c53d073ca02f8111d5d925ddbe32df4b4abae8f0))
* **bundle:** preserve metadata on replacement ([a69cf5e](https://github.com/brandonocasey/rom-weaver/commit/a69cf5e97676568e859a862b82c24fafb2ca072f))
* **bundle:** reset bundle format to v1 ([91abe6f](https://github.com/brandonocasey/rom-weaver/commit/91abe6fcca8e424dbc833abcabece54bae19c6f9))
* **cargo:** publish workspace crates ([92135f9](https://github.com/brandonocasey/rom-weaver/commit/92135f9a9da456038eb026e591fe3b042b8a1018))
* **ci:** add pull request preview deployments ([5386f6f](https://github.com/brandonocasey/rom-weaver/commit/5386f6fdf16163de06e48542b051a7e675bcf63f))
* **cli:** accept '-' stdin input for checksum and probe ([aedb4cc](https://github.com/brandonocasey/rom-weaver/commit/aedb4ccd78ebafb6053651b085e314d62e44a013))
* **cli:** add --color/--no-color, completions, unify entry ([b88bfba](https://github.com/brandonocasey/rom-weaver/commit/b88bfba5298f3e53e352887b516b3bf3c3f5f583))
* **cli:** add configurable log levels ([13a7775](https://github.com/brandonocasey/rom-weaver/commit/13a77754bfb02fbb621752bfaa1aac2ae3e06950))
* **cli:** add dependency trace flag ([a98891f](https://github.com/brandonocasey/rom-weaver/commit/a98891ffa5f0d32943267c8cb42bc5a94fdc8d50))
* **cli:** add prebuilt install methods ([23a2197](https://github.com/brandonocasey/rom-weaver/commit/23a2197ed6b848d85e1bfec3cf3cda96fcf62c17))
* **cli:** add weave alias for patch apply ([4653c0e](https://github.com/brandonocasey/rom-weaver/commit/4653c0e02102b94830bade3ec515b1529d12d9d4))
* **cli:** preflight input and output access ([f757fd9](https://github.com/brandonocasey/rom-weaver/commit/f757fd9bbd8780f1353af1b4232b4f35ecb3ea96))
* **cli:** publish native npm packages ([18544a2](https://github.com/brandonocasey/rom-weaver/commit/18544a27b36306b21a74711c4ab5f40c1d30e204))
* **cli:** unify bundle with apply + schema authoring ([6c088a0](https://github.com/brandonocasey/rom-weaver/commit/6c088a06e64c3a0f5aca53bc4e2dca91292c8339))
* **core:** granular patch check scopes ([636c796](https://github.com/brandonocasey/rom-weaver/commit/636c796e6f9828d2b68c1e92f58c1baa9aa9ba7a))
* **core:** name the path an i/o failure blames ([f442b29](https://github.com/brandonocasey/rom-weaver/commit/f442b29708d9271d4997bb29e7d2c49e4a875317))
* **docker:** publish major series tag from 1.0.0 on ([1bed0f0](https://github.com/brandonocasey/rom-weaver/commit/1bed0f02a7323f335ef9152338b4c5a499f4b309))
* **patch:** add editable patch version/author metadata ([a3598e2](https://github.com/brandonocasey/rom-weaver/commit/a3598e23286d093801adb3b34bb47a6e67172c49))
* **patch:** add format-aware preflight ([57c56ba](https://github.com/brandonocasey/rom-weaver/commit/57c56ba5e31b8863e30f4369da4ecb19352d0322))
* **patches:** add typed Solid metadata ([a6bfa29](https://github.com/brandonocasey/rom-weaver/commit/a6bfa29b5c20d23a8acadf2ad33b1440c9e23d97))
* **patches:** auto-detect N64 byte order ([0dc3afd](https://github.com/brandonocasey/rom-weaver/commit/0dc3afdbf735a4926513c1e898d9de9084e78a37))
* **patches:** report normalized whole-file endpoint metadata ([ce4bf9f](https://github.com/brandonocasey/rom-weaver/commit/ce4bf9fc5a0f3a7a4306d758213e7a8e7e7ca4bc))
* **prototype:** add ROM edge cases ([f70e9dc](https://github.com/brandonocasey/rom-weaver/commit/f70e9dcb6fb9ed03d518e4a84fb1ad13d49a5896))
* **prototype:** explore patch layout ([f883ddf](https://github.com/brandonocasey/rom-weaver/commit/f883ddfef47838355a62d242e847afa649e34bfe))
* **react:** add license attribution to settings dialog ([c028a0b](https://github.com/brandonocasey/rom-weaver/commit/c028a0b6454b213bc4ee59cfba0f651a4c6efccf))
* **react:** author basis select + basis frozen into bundle exports ([d910b63](https://github.com/brandonocasey/rom-weaver/commit/d910b63195deb48833d8cb955cd5eb65c3240a62))
* **react:** chain verdict chips + one-click order fix ([eb5e0e0](https://github.com/brandonocasey/rom-weaver/commit/eb5e0e08d7f3c7413037221d6c82428985aaeb85))
* **react:** localize chain verification chrome + disc-track actuals fix ([3a92e34](https://github.com/brandonocasey/rom-weaver/commit/3a92e3461e1a62f10d7bda5c28b17e824ec99256))
* **react:** move patch card actions into a three-dot menu ([241b069](https://github.com/brandonocasey/rom-weaver/commit/241b06929127a7855819d770eabda69415fd1daf))
* **react:** plan-driven output verification line ([33fc898](https://github.com/brandonocasey/rom-weaver/commit/33fc89824091ed6764830be1b5937de03fffa979))
* **react:** plan-fed ROM Expected group + base-conflict notice ([e03b363](https://github.com/brandonocasey/rom-weaver/commit/e03b363771a3c8decc568e38d1142ac01b8273f7))
* **react:** plan-mode chain validation ([0ec8365](https://github.com/brandonocasey/rom-weaver/commit/0ec8365b27ea237e8d0ab00607353195ff94bca0))
* **react:** remove report-issue button from log dialog ([2a6630d](https://github.com/brandonocasey/rom-weaver/commit/2a6630d1f49819fdd07ce311a53193aaf343b36e))
* **react:** rename apply workflow to weave ([bd22716](https://github.com/brandonocasey/rom-weaver/commit/bd22716bfa6c9a5cb486cd633d72c83c2a39d8af))
* **react:** show bundle package as apply options readout ([e24b0a3](https://github.com/brandonocasey/rom-weaver/commit/e24b0a3094ad1cc7d4400313ffbf5b1ebf95b810))
* **react:** show bundle package dropdown in output options synced to settings ([0a5a25b](https://github.com/brandonocasey/rom-weaver/commit/0a5a25b5672cc97a8df60cf4c95badf242880351))
* **react:** unify patch checks into one editable drawer, drop bundle-author mode ([00fa1fa](https://github.com/brandonocasey/rom-weaver/commit/00fa1fa4b28dd688556c1a5913ccc9b3643b1bc9))
* **react:** unify patch meta control slot ([05dd16b](https://github.com/brandonocasey/rom-weaver/commit/05dd16bdc012af797d8a455989e679f603f4db50))
* **react:** verify entered patch checks against the ROM ([53699a8](https://github.com/brandonocasey/rom-weaver/commit/53699a8150bd50b00142cc51c9ff5479e3af1eab))
* **wasm:** forward configurable log levels ([8dc45c2](https://github.com/brandonocasey/rom-weaver/commit/8dc45c223b8718b6c73e4a58cf6238ff4a8c1c10))
* **webapp:** add first weave demo ([fdf0b2e](https://github.com/brandonocasey/rom-weaver/commit/fdf0b2e3aa72c461d72a11eba25c6df5cbc16ee5))
* **webapp:** adopt renamed CLI arg wire fields ([3a350b7](https://github.com/brandonocasey/rom-weaver/commit/3a350b77b4e18464d6c13f0d6dedd85df425c59e))
* **webapp:** channel identity + selectable accent themes ([b0b510e](https://github.com/brandonocasey/rom-weaver/commit/b0b510ef486aca5746959e6c9baaefb260509263))
* **webapp:** clarify patch preflight ([10f84eb](https://github.com/brandonocasey/rom-weaver/commit/10f84eb6fbcfacaace9671678e9fd1ffe16f5a2a))
* **webapp:** improve patch selection dialog ([394b180](https://github.com/brandonocasey/rom-weaver/commit/394b180887a0ce48144fac8b43db067e9cb09e5a))
* **webapp:** re-dye the logo per accent and per-channel app icons ([e704e68](https://github.com/brandonocasey/rom-weaver/commit/e704e681fa988ad88fea0856385b7ddc371b8ef1))
* **webapp:** redirect www to the bare apex ([7175fe6](https://github.com/brandonocasey/rom-weaver/commit/7175fe6e0b6428d69c874919a9f1bc78195ad2f9))
* **webapp:** relabel donate link as tip ([c4aa94f](https://github.com/brandonocasey/rom-weaver/commit/c4aa94f836214b7919ec6894c3b322362c172e08))
* **webapp:** replace a patch from an archive ([a9e9049](https://github.com/brandonocasey/rom-weaver/commit/a9e9049cddffc13d3e1fecc638bd18cf503ba2e3))
* **webapp:** show accent colours as swatches, drop the channel URL override ([1aaf26b](https://github.com/brandonocasey/rom-weaver/commit/1aaf26b2d3f4bb19d5dbcbba8176f80cd3892a13))
* **webapp:** virtualize log dialog trace list ([4f34205](https://github.com/brandonocasey/rom-weaver/commit/4f3420583635310348982440bba78414c1c2aac9))
* **webapp:** warn on doubled output extension ([f1bea83](https://github.com/brandonocasey/rom-weaver/commit/f1bea83f8bd210593cac833eb8ad2c810eb394eb))


### Bug Fixes

* **app:** verify no-evidence patches against base ([dd5668a](https://github.com/brandonocasey/rom-weaver/commit/dd5668a0aee7e7a15f819d77a03b33b62b99be2e))
* **bundle:** host schema $id on github pages ([e5be829](https://github.com/brandonocasey/rom-weaver/commit/e5be829b90a3ae91f97674f57825eb373ee892a6))
* **bundle:** point schema $id at rom-weaver.com ([4ada54f](https://github.com/brandonocasey/rom-weaver/commit/4ada54f39b3b3a9dd0abaeefc24719d7cf02f3eb))
* **cargo:** make workspace crates publishable ([#24](https://github.com/brandonocasey/rom-weaver/issues/24)) ([1b87942](https://github.com/brandonocasey/rom-weaver/commit/1b87942e00734c0caba0f5b6da79984f59682b27))
* **cargo:** restore xdvdfs dev-dependencies dropped by publish metadata ([8d75a39](https://github.com/brandonocasey/rom-weaver/commit/8d75a39892d2e392576a84d14e3a9338daae10a5))
* **chd:** bound split checksum workers ([2e95883](https://github.com/brandonocasey/rom-weaver/commit/2e9588368f8985bf5909c89b1b85454c88703711))
* **ci:** drop --offline from third-party license metadata ([535299b](https://github.com/brandonocasey/rom-weaver/commit/535299bd0bff24197574506a729c300f6e7212c0))
* **ci:** match cloudflare already-exists error code 8000002 ([a990607](https://github.com/brandonocasey/rom-weaver/commit/a990607822db4ac395773590a6f18d63158b5e3a))
* **ci:** repair the pipeline from toolchain provisioning through e2e ([#13](https://github.com/brandonocasey/rom-weaver/issues/13)) ([670adab](https://github.com/brandonocasey/rom-weaver/commit/670adabbe297fe97050d8b1282df12b4f7dfcf26))
* **ci:** unbreak npm ci and the release workflow's pre-checkout gh calls ([#31](https://github.com/brandonocasey/rom-weaver/issues/31)) ([e945c2a](https://github.com/brandonocasey/rom-weaver/commit/e945c2abcb5822f4149720cf617b5e53560d4beb))
* **cli:** align smoke and man packaging ([4a1ab01](https://github.com/brandonocasey/rom-weaver/commit/4a1ab0169dca3aea826063e9ada45cbdfebe5726))
* **cli:** migrate remaining wasm payloads, scripts, and expect/assume edges ([4ad7de3](https://github.com/brandonocasey/rom-weaver/commit/4ad7de386a480fc7a50493d83d08a85bf1e5ba19))
* **cli:** silence bundle context warning ([7b53012](https://github.com/brandonocasey/rom-weaver/commit/7b53012a95ffdda842668f0077ad35a34aaf8cc5))
* **cli:** update user-facing strings that named removed flags ([5a9e7e2](https://github.com/brandonocasey/rom-weaver/commit/5a9e7e2bf165fac677934c5dd277093b82111375))
* **config:** exclude vendored rust from fmt gate ([9f38de5](https://github.com/brandonocasey/rom-weaver/commit/9f38de516089297565e78a52af0f02845240fec8))
* **deps:** restore vendor submodule gitlinks ([6c737be](https://github.com/brandonocasey/rom-weaver/commit/6c737be0f3efe28be79086b9c3f62e8d9d3364f4))
* **docker:** let the CLI image run as any --user ([7d01bec](https://github.com/brandonocasey/rom-weaver/commit/7d01beccef74ae0cf6ca790755fe4b0a9340d4a2))
* **docker:** set pipefail for piped builder RUNs ([e42bc80](https://github.com/brandonocasey/rom-weaver/commit/e42bc80b1d8e17b51093720956eb7aa051bbef6a))
* **docs:** stop doctoc rewriting non-markdown files ([e3f09b2](https://github.com/brandonocasey/rom-weaver/commit/e3f09b2cf2d12f40c2b337ba923a87280d4ab0be))
* **e2e:** pass inputs with explicit flags ([5c58a6c](https://github.com/brandonocasey/rom-weaver/commit/5c58a6cf1ccee2f8ecb492520f2392a549ff6f4c))
* **metadata:** normalize author name ([2464b90](https://github.com/brandonocasey/rom-weaver/commit/2464b905a72a68c4a3ff556da1e670c54e54cc8f))
* **nod:** resync vendored fork with upstream, dropping read-on-main ([3b982cf](https://github.com/brandonocasey/rom-weaver/commit/3b982cfbcc0af1148a2b6ef054307a84af9465d4))
* **prototype:** refine narrow layout ([73e3605](https://github.com/brandonocasey/rom-weaver/commit/73e360536cd4955de3fa4f0f3e86688dc25ef9de))
* **react:** clarify output header mode ([c52cb5d](https://github.com/brandonocasey/rom-weaver/commit/c52cb5d7de3da274117c4903f0a6a541e86c0509))
* **react:** cluster mobile masthead tools, 44px touch targets ([a814786](https://github.com/brandonocasey/rom-weaver/commit/a81478602ae3b1d29f4e95ee1ae163fc6c3de4a0))
* **react:** header pin on the meta line, themed check add/remove, edits re-verify ([4dd65fc](https://github.com/brandonocasey/rom-weaver/commit/4dd65fcab94cf0645118f2f01fd9a674f05e0c91))
* **react:** hide internal operations scratch dir from surfaced paths ([b6621b8](https://github.com/brandonocasey/rom-weaver/commit/b6621b8a579727aba89497757c360f29020ac2f1))
* **react:** inset checks chip and hint from frame ([163d786](https://github.com/brandonocasey/rom-weaver/commit/163d786eb936626dd8c504f10685221303ce2f02))
* **react:** label bundle action format ([961c9db](https://github.com/brandonocasey/rom-weaver/commit/961c9db1a81256ef5bf6ecfefbcb90835cf48a88))
* **react:** match paired BYTES check seam to row edges ([6dd6904](https://github.com/brandonocasey/rom-weaver/commit/6dd690436e028f601fd675998b66bfe2e7c2e995))
* **react:** move mobile nav to masthead ([cf21be1](https://github.com/brandonocasey/rom-weaver/commit/cf21be1b6979e6267786b6998505b9d4d07b7f7e))
* **react:** move Select all toolbar to bottom of patch-select modal ([07c52f3](https://github.com/brandonocasey/rom-weaver/commit/07c52f3f9055c27f72319ac7f1d140892448f367))
* **react:** reconcile strict lint rebase ([367ae8b](https://github.com/brandonocasey/rom-weaver/commit/367ae8ba6de1ce99708862fc1550f06d4bb2c2d2))
* **react:** satisfy biome defaults ([73c916b](https://github.com/brandonocasey/rom-weaver/commit/73c916b7f6eea0575012193441cbec912ad0e2c9))
* **react:** satisfy strict lint checks ([b0fb057](https://github.com/brandonocasey/rom-weaver/commit/b0fb05736c8f3dd54d76653013796207b6aa6fcc))
* **react:** shorten build version display ([baac954](https://github.com/brandonocasey/rom-weaver/commit/baac954c707ccaba15858e290128fbd1813d0b85))
* **react:** stop ios lag and view-transition flicker ([5b5b6fb](https://github.com/brandonocasey/rom-weaver/commit/5b5b6fbb2c2342b5c8899d6d69c042c03989293a))
* **react:** strip operations scratch dir from patch selection breadcrumbs ([d0f024e](https://github.com/brandonocasey/rom-weaver/commit/d0f024e49bb903b3dd50da3c55ba073dc5713aab))
* **react:** unify form control text size on ios ([a78e69e](https://github.com/brandonocasey/rom-weaver/commit/a78e69e72c86823ca4b3cc44cd2ed804140ce3db))
* **react:** update project links ([1b0c597](https://github.com/brandonocasey/rom-weaver/commit/1b0c5978876e3a25f4568d2a6f934efbb27abea2))
* **react:** use server.ws for vite hmr options ([3a4d11b](https://github.com/brandonocasey/rom-weaver/commit/3a4d11b6f99e294848a59169fe663b83c1f2f8a5))
* **release:** aggregate prerelease changelogs ([#22](https://github.com/brandonocasey/rom-weaver/issues/22)) ([421618f](https://github.com/brandonocasey/rom-weaver/commit/421618f8df984ce87baf8f3d46c47a0bf1947821))
* **release:** keep prereleases off latest for npm and docker ([651c1ac](https://github.com/brandonocasey/rom-weaver/commit/651c1ac78c066a4f9607eef7891dcd6dc073a35d))
* **release:** name the prerelease channel beta everywhere ([401c105](https://github.com/brandonocasey/rom-weaver/commit/401c105312c80b75180cc7b3f51952cb5ac951e3))
* resolve open CodeQL security alerts ([#29](https://github.com/brandonocasey/rom-weaver/issues/29)) ([43f49fd](https://github.com/brandonocasey/rom-weaver/commit/43f49fde351149c8f201f426754717c2152dadbf))
* **rust:** remove lint suppression debt ([6064640](https://github.com/brandonocasey/rom-weaver/commit/6064640cc3e216bca51a28323b3c6de5ba62d733))
* **vendor:** repair vendored test targets exposed by workspace membership ([12c6b91](https://github.com/brandonocasey/rom-weaver/commit/12c6b91f1d06f4582b8cc22c5f5bba9d64046ec3))
* **webapp:** align log header controls ([6e5ae23](https://github.com/brandonocasey/rom-weaver/commit/6e5ae2350be5e9d7f2bd17edc2d99647227d93ac))
* **webapp:** compress the generated service worker ([abfb014](https://github.com/brandonocasey/rom-weaver/commit/abfb0149084d68d565201509b8471e864236065d))
* **webapp:** derive nested thread worker URL from the worker's own script ([#30](https://github.com/brandonocasey/rom-weaver/issues/30)) ([e04e8fd](https://github.com/brandonocasey/rom-weaver/commit/e04e8fd2e6ebc1e2d9c1dea36b73c7a22bbe1d55))
* **webapp:** drop CNAME from the static asset copy list ([3e0ab2e](https://github.com/brandonocasey/rom-weaver/commit/3e0ab2e75bd92022998f8d42f542b949bccc0d60))
* **webapp:** emit gzip siblings alongside brotli ([5fd2e07](https://github.com/brandonocasey/rom-weaver/commit/5fd2e07db1e33800614429de6193c9e6e3e716b9))
* **webapp:** group discs during staging ([c583163](https://github.com/brandonocasey/rom-weaver/commit/c583163a89d7a051984e43052ecd0edc3289d6f5))
* **webapp:** keep chained patch verdicts through readiness ([0825c43](https://github.com/brandonocasey/rom-weaver/commit/0825c43e835bba48b272e2781238a19560be997f))
* **webapp:** keep log actions right aligned ([5b80433](https://github.com/brandonocasey/rom-weaver/commit/5b80433ea55d64316c4e038f5dad67628f30e552))
* **webapp:** keep progress cancel off the bar on phones ([334e703](https://github.com/brandonocasey/rom-weaver/commit/334e7033d532c8253b8fa9df16a66ca206f7c891))
* **webapp:** move disc checksum timing ([3a957ad](https://github.com/brandonocasey/rom-weaver/commit/3a957adf6fe5d19952513ba8ec2cff793b988da4))
* **webapp:** patch brace-expansion DoS advisories ([e7be870](https://github.com/brandonocasey/rom-weaver/commit/e7be87020f941bf6379502b0d2ddb2879517bf9d))
* **webapp:** preserve patchless output extension ([82ddaf9](https://github.com/brandonocasey/rom-weaver/commit/82ddaf92fbb769a8c506b7356257b8a792224e74))
* **webapp:** preserve staging fallbacks ([37c7847](https://github.com/brandonocasey/rom-weaver/commit/37c7847b7fd7abccfd1b114c0fd7afe8436dd3ae))
* **webapp:** prevent duplicate validation ([c2d4326](https://github.com/brandonocasey/rom-weaver/commit/c2d43264cf857a7508d90591fe96100546b8e875))
* **webapp:** regenerate first-weave sample at bundle v1 ([f7948b0](https://github.com/brandonocasey/rom-weaver/commit/f7948b009bacb08d71bac841db5138e6b82d5549))
* **webapp:** restore Create tab label ([1219dbe](https://github.com/brandonocasey/rom-weaver/commit/1219dbe39a73298e423cbc7b44c6817881824985))
* **webapp:** retire stale download when new files are dropped ([bc83d2f](https://github.com/brandonocasey/rom-weaver/commit/bc83d2fe63ce13051140398587793e4ea92e1eb7))
* **webapp:** retry OPFS removal while a handle is closing ([59644dc](https://github.com/brandonocasey/rom-weaver/commit/59644dc2d657fc6c290845866ebfb2cd453d9060))
* **webapp:** settle bundle verification ([fa57fa9](https://github.com/brandonocasey/rom-weaver/commit/fa57fa98cdda27c1bb8ac46be270039f78bb167c))
* **webapp:** show extracted files in drawer ([5b41a02](https://github.com/brandonocasey/rom-weaver/commit/5b41a0289724554903e22f31f16a115e8a3b551d))
* **webapp:** stack create sources and seat the swap hinge ([b5788ca](https://github.com/brandonocasey/rom-weaver/commit/b5788cad01d2d054873ee188afb08ee69a7049df))
* **webapp:** trace page-wide file drops ([8c68498](https://github.com/brandonocasey/rom-weaver/commit/8c68498a8450f393457121fa7a46e72b0ed15370))


### Performance Improvements

* **app:** batch independent patch validation into one wasm call ([c5a7063](https://github.com/brandonocasey/rom-weaver/commit/c5a7063a354a5876aa774cc34832ea1dd2ad46c1))
* **app:** skip container probe cascade for identified patch entries ([da5bd83](https://github.com/brandonocasey/rom-weaver/commit/da5bd8333f0fc65fa4c3f9cb280ee012de5a4c4c))
* **ci:** cache nightly wasm artifact ([3d8c290](https://github.com/brandonocasey/rom-weaver/commit/3d8c2900a632608bfb334fccddedaecacc682300))
* **ci:** shorten required workflow path ([7512274](https://github.com/brandonocasey/rom-weaver/commit/7512274f7805089d23610b960a3b12b608854854))
* **react:** defer mobile runner eviction until work drains ([d60f4ac](https://github.com/brandonocasey/rom-weaver/commit/d60f4ac2b2b05afc8bffce9686e8e05996e125c0))
* **react:** reuse warm wasm runner for light ops on apple mobile ([98f6dc8](https://github.com/brandonocasey/rom-weaver/commit/98f6dc8b0b0bb1314693499bf31007731ea154a2))
* **react:** skip deep validation for disabled patches ([48f8607](https://github.com/brandonocasey/rom-weaver/commit/48f86070c59b7219f2e4a5c1d1e14a8e8ad6db1a))
* **release:** reuse tested wasm artifact ([524ec78](https://github.com/brandonocasey/rom-weaver/commit/524ec78209425711a821674e56af32f2c259882a))
* **webapp:** re-stage only the swapped patch on replace ([1b8f550](https://github.com/brandonocasey/rom-weaver/commit/1b8f5502151315c1aa5599d6de4e215c5cab5641))
* **webapp:** reduce first-drop latency ([a36b5b3](https://github.com/brandonocasey/rom-weaver/commit/a36b5b383512622efd5e15c769834053aa4264a1))


### Reverts

* **nod:** remove split codec gates ([2490c37](https://github.com/brandonocasey/rom-weaver/commit/2490c3721b781bf1c9ebfc38d47a7863ee14b388))


### Code Refactoring

* **cli:** unify arg structs, filter enum, expect/assume tokens ([f2ccf9e](https://github.com/brandonocasey/rom-weaver/commit/f2ccf9e55472715f593f1fe6e6b66b1c588dedbc))
* **webapp:** rename workerThreads to threads ([443604f](https://github.com/brandonocasey/rom-weaver/commit/443604fe8f1cb98a3ac68c154955464e089c42e4))
