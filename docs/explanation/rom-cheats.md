# ROM cheats

Learn why some cheat codes can be baked directly into a ROM file while live-memory (RAM) codes only work while an emulator runs.

Some cheat codes permanently change data in the game file, such as starting lives or unlocked items. Others only work while the game is actively running in an emulator's live memory (RAM), such as infinite health during a level.

Each cheat code targets a memory address (a location in the game) and sets a value there. When that location is inside the game file itself (cartridge ROM), rom-weaver writes that change directly into the new output ROM file.

When a code targets live emulator memory (RAM) instead, the game file does not hold that memory, so rom-weaver cannot write the cheat into the file. rom-weaver marks that cheat **Unsupported** and explains why: it targets live memory, one of its linked lines does, it needs you to fill in a custom number (a parameter value), or it uses an emulator-only format (a RetroArch cheat entry) rather than a native cheat code.

Some named cheats contain several linked lines (subcodes). rom-weaver marks the whole entry as unsupported unless every line writes to the game file itself.

Matching a ROM's checksum (digital fingerprint) identifies a known version of a game. It does not guarantee that a community-submitted cheat works properly on that version—the cheat database carries codes as published, not verified against every part of the game.

If you apply patches first, rom-weaver applies your ROM cheats to the already-patched game file so the changes land in the right places.

In the browser, identifying the game, decoding cheats, and writing them into your file all happen on your device. Your ROM bytes and checksums are never uploaded.

For the browser task, see [Use cheats in the browser](../how-to/use-browser-cheats.md).

For database fields and licensing, see [Cheat database reference](../reference/cheat-database.md).
