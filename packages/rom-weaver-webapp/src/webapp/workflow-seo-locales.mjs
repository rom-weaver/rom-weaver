/**
 * Localized SEO title and description for every indexed tool and landing route.
 * Keys are the route's canonical English slug ("" for the landing page).
 * Every localized title is at most 60 characters and every description is 100-155
 * characters; scripts/seo-html.test.mjs enforces both limits.
 */
const WORKFLOW_SEO_LOCALES = Object.freeze({
  es: {
    "": {
      description:
        "Parcheador y kit de ROM gratis en línea: aplica BPS, IPS, UPS y xdelta, convierte CHD o RVZ a ISO e identifica ROMs localmente. Sin subidas.",
      title: "rom-weaver: Parcheador y kit de ROM en línea",
    },
    "weave-rom-patches": {
      description:
        "Agrupa varios parches de ROM, su orden y sus sumas de verificación en un tejido local en tu navegador y aplícalo con verificación. Sin subidas.",
      title: "Empaqueta parches de ROM en un tejido | rom-weaver",
    },
    "create-rom-patch": {
      description:
        "Crea parches BPS, IPS, IPS32, UPS, xdelta, VCDIFF, PPF y más en línea desde ROMs modificados o códigos de truco compatibles. Sin subidas.",
      title: "Crea parches de ROM en línea | rom-weaver",
    },
    "file-checksum": {
      description:
        "Calcula CRC32, MD5, SHA-1, SHA-256 y hashes de RetroAchievements (RA) localmente en tu navegador. Comprueba ROMs o archivos contra hashes esperados.",
      title: "Calculadora CRC32, MD5 y SHA online | rom-weaver",
    },
    "compress-files": {
      description:
        "Convierte ISO, BIN/CUE o GDI a CHD, ISO de GameCube/Wii a RVZ y ROMs de 3DS a Z3DS/ZCCI localmente en tu navegador, además de ZIP y 7z. Sin subidas.",
      title: "ISO a CHD y RVZ: comprime ROMs online | rom-weaver",
    },
    "convert-files": {
      description:
        "Convierte ISO o BIN/CUE a CHD, ISO a RVZ o CHD, RVZ, Z3DS y archivos comprimidos de vuelta a archivos sin procesar, y partidas, localmente. Sin subidas.",
      title: "Convierte ROMs online: CHD, RVZ, ISO y Z3DS | rom-weaver",
    },
    "extract-files": {
      description:
        "Extrae archivos de ZIP, 7z y RAR, imágenes de disco CHD y RVZ, y ROMs de 3DS Z3DS o ZCCI localmente en tu navegador. Sin subidas.",
      title: "Conversor RVZ a ISO y CHD a ISO online | rom-weaver",
    },
    "identify-rom": {
      description:
        "Identifica ROMs o compara hashes CRC32, MD5 y SHA-1 con volcados conocidos. Encuentra juegos, regiones y revisiones, y revisa trucos. Sin subidas.",
      title: "Identificador de ROMs y sumas de verificación | rom-weaver",
    },
    "apply-rom-patches": {
      description:
        "Suelta una ROM y un parche IPS juntos en tu navegador sin subidas. Prueba archivos de ejemplo. Añade trucos compatibles o aplica BPS, UPS, xdelta y PPF.",
      title: "Parcheador de ROM online: BPS, IPS, UPS y PPF | rom-weaver",
    },
    "trim-rom": {
      description:
        "Recorta el relleno no usado de ROMs NDS, GBA, 3DS y XISO de Xbox, o restaura el relleno al tamaño completo, localmente en tu navegador. Sin subidas.",
      title: "Recorta ROMs online: NDS, GBA, 3DS y Xbox | rom-weaver",
    },
    "ppf-undo": {
      description:
        "Deshaz un parche PPF3 usando sus bytes originales guardados y descarga una ROM restaurada. Requiere el parche exacto con datos de deshacer. Sin subidas.",
      title: "Deshaz parches PPF online | rom-weaver",
    },
    "create-m3u-playlist": {
      description:
        "Crea una lista M3U para un juego multidisco localmente. Renombra los discos, ordena los archivos para tu frontend y descarga un ZIP. Sin subidas.",
      title: "Crea listas M3U para juegos multidisco | rom-weaver",
    },
    "rom-save-editor": {
      description:
        "Edita partidas compatibles, incluidas Pokémon, Zelda y Super Mario World, localmente en tu navegador. Las sumas se recalculan al exportar. Sin subidas.",
      title: "Editor de partidas: Pokémon, Zelda y más | rom-weaver",
    },
    "rom-emulator": {
      description:
        "Emula ROMs con EmulatorJS: NES, SNES, GBA, N64, DS, 3DS, GameCube, Wii, PS1, PS2, PSP, Saturn, Atari, PC Engine, Neo Geo Pocket y más. Sin subidas.",
      title: "Emulador de ROM online: juega y prueba ROMs | rom-weaver",
    },
    "apply-cheats": {
      description:
        "Aplica códigos de truco compatibles a archivos ROM localmente en tu navegador y descarga la ROM modificada. Sin subidas ni cuenta.",
      title: "Aplica códigos de trucos a ROMs online | rom-weaver",
    },
    "create-rom-cheat-patch": {
      description:
        "Crea un parche de ROM a partir de códigos de truco compatibles localmente en tu navegador. Elige un formato de parche y descarga sin subir tu ROM.",
      title: "Crea parches de ROM desde códigos de truco | rom-weaver",
    },
    "convert-save": {
      description:
        "Convierte partidas entre formatos de emulador y flashcart, como DSV, SPS, SRM y SAV, o cambia el tamaño de una partida en tu navegador. Sin subidas.",
      title: "Convierte partidas: SAV, SRM y DSV online | rom-weaver",
    },
  },
  de: {
    "": {
      description:
        "Kostenlos: ROM-Patcher und Toolkit. BPS-, IPS-, UPS- und xdelta-Patches anwenden, CHD oder RVZ zu ISO wandeln und ROMs lokal identifizieren. Ohne Upload.",
      title: "rom-weaver: Online-ROM-Patcher und Toolkit",
    },
    "weave-rom-patches": {
      description:
        "Mehrere ROM-Patches, ihre Reihenfolge und Prüfsummen lokal im Browser zu einem Weave bündeln und mit Prüfung anwenden. Ohne Upload.",
      title: "Mehrere ROM-Patches zu einem Weave bündeln | rom-weaver",
    },
    "create-rom-patch": {
      description:
        "Erstelle BPS-, IPS-, IPS32-, UPS-, xdelta-, VCDIFF-, PPF- und weitere ROM-Patches online aus geänderten ROMs oder unterstützten Cheat-Codes. Ohne Upload.",
      title: "ROM-Patches online erstellen | rom-weaver",
    },
    "file-checksum": {
      description:
        "Berechne CRC32, MD5, SHA-1, SHA-256 und RetroAchievements-Hashes (RA) lokal im Browser. Prüfe ROMs oder Dateien gegen erwartete Prüfsummen.",
      title: "CRC32-, MD5- & SHA-Prüfsummen online | rom-weaver",
    },
    "compress-files": {
      description:
        "ISO, BIN/CUE oder GDI zu CHD, GameCube-/Wii-ISO zu RVZ und 3DS-ROMs zu Z3DS/ZCCI lokal im Browser umwandeln, dazu ZIP und 7z. Ohne Upload.",
      title: "ISO zu CHD & RVZ: ROMs online komprimieren | rom-weaver",
    },
    "convert-files": {
      description:
        "ISO oder BIN/CUE zu CHD, ISO zu RVZ oder CHD, RVZ, Z3DS und Archive zurück in Rohdateien umwandeln, dazu Spielstände, lokal im Browser. Ohne Upload.",
      title: "ROMs online umwandeln: CHD, RVZ, ISO & Z3DS | rom-weaver",
    },
    "extract-files": {
      description:
        "Dateien aus ZIP-, 7z- und RAR-Archiven, CHD- und RVZ-Disc-Images sowie Z3DS- oder ZCCI-3DS-ROMs lokal im Browser extrahieren. Ohne Upload.",
      title: "RVZ zu ISO & CHD zu ISO Konverter online | rom-weaver",
    },
    "identify-rom": {
      description:
        "Identifiziere ROMs oder prüfe CRC32-, MD5- und SHA-1-Hashes gegen bekannte Dumps. Finde Spiele, Regionen, Revisionen und Cheat-Codes. Ohne Upload.",
      title: "ROM-Identifikator & Prüfsummenprüfer online | rom-weaver",
    },
    "apply-rom-patches": {
      description:
        "ROM und IPS-Patch ohne Upload im Browser ablegen. Beispieldateien testen. Unterstützte Cheat-Codes hinzufügen oder BPS, UPS, xdelta und PPF anwenden.",
      title: "ROM-Patcher online: BPS, IPS, UPS & PPF | rom-weaver",
    },
    "trim-rom": {
      description:
        "Ungenutztes Padding aus Nintendo DS-, GBA-, 3DS- und Xbox-XISO-ROMs entfernen oder Padding auf volle Größe wiederherstellen, lokal im Browser. Ohne Upload.",
      title: "ROMs online kürzen: NDS, GBA, 3DS & Xbox | rom-weaver",
    },
    "ppf-undo": {
      description:
        "PPF3-Patch mit gespeicherten Originalbytes rückgängig machen und eine ROM lokal im Browser wiederherstellen. Braucht den Patch mit Undo-Daten. Ohne Upload.",
      title: "PPF-Patches online rückgängig machen | rom-weaver",
    },
    "create-m3u-playlist": {
      description:
        "Erstelle eine M3U-Playlist für ein Multi-Disc-Spiel lokal im Browser. Benenne Discs um, ordne die Dateien für dein Frontend und lade eine ZIP. Ohne Upload.",
      title: "M3U-Playlists für Multi-Disc-Spiele | rom-weaver",
    },
    "rom-save-editor": {
      description:
        "Bearbeite unterstützte Spielstände wie Pokémon, Zelda und Super Mario World lokal im Browser. Prüfsummen werden beim Export neu berechnet. Ohne Upload.",
      title: "Savegame-Editor online: Pokémon, Zelda & mehr | rom-weaver",
    },
    "rom-emulator": {
      description:
        "ROMs mit EmulatorJS emulieren: NES, SNES, GBA, N64, DS, 3DS, GameCube, Wii, PS1, PS2, PSP, Saturn, Atari, PC Engine, Neo Geo Pocket und mehr. Ohne Upload.",
      title: "ROM-Emulator online: ROMs spielen & testen | rom-weaver",
    },
    "apply-cheats": {
      description:
        "Unterstützte Cheat-Codes lokal im Browser auf ROM-Dateien anwenden und die geänderte ROM herunterladen. Ohne Upload und ohne Konto.",
      title: "Cheat-Codes online auf ROMs anwenden | rom-weaver",
    },
    "create-rom-cheat-patch": {
      description:
        "Erstelle einen ROM-Patch aus unterstützten Cheat-Codes lokal im Browser. Wähle ein Patch-Format und lade den Patch herunter, ohne deine ROM hochzuladen.",
      title: "ROM-Patches aus Cheat-Codes erstellen | rom-weaver",
    },
    "convert-save": {
      description:
        "Spielstände zwischen Emulator- und Flashcart-Formaten wie DSV, SPS, SRM und SAV umwandeln oder ihre Größe lokal im Browser ändern. Ohne Upload.",
      title: "Spielstände umwandeln: SAV, SRM & DSV | rom-weaver",
    },
  },
  "pt-br": {
    "": {
      description:
        "Patcher e kit de ROM grátis online: aplique patches BPS, IPS, UPS e xdelta, converta CHD ou RVZ para ISO e identifique ROMs localmente. Sem uploads.",
      title: "rom-weaver: Patcher de ROM e kit online",
    },
    "weave-rom-patches": {
      description:
        "Agrupe vários patches de ROM, sua ordem e somas de verificação em um weave local no navegador e aplique com verificação. Sem uploads.",
      title: "Junte vários patches de ROM em um weave | rom-weaver",
    },
    "create-rom-patch": {
      description:
        "Crie patches BPS, IPS, IPS32, UPS, xdelta, VCDIFF, PPF e outros online a partir de ROMs modificadas ou códigos de trapaça compatíveis. Sem uploads.",
      title: "Crie patches de ROM online | rom-weaver",
    },
    "file-checksum": {
      description:
        "Calcule CRC32, MD5, SHA-1, SHA-256 e hashes do RetroAchievements (RA) localmente no navegador. Verifique ROMs ou arquivos contra hashes esperados.",
      title: "Calculadora CRC32, MD5 e SHA online | rom-weaver",
    },
    "compress-files": {
      description:
        "Converta ISO, BIN/CUE ou GDI para CHD, ISO de GameCube/Wii para RVZ e ROMs de 3DS para Z3DS/ZCCI localmente no navegador, além de ZIP e 7z. Sem uploads.",
      title: "ISO para CHD e RVZ: comprima ROMs | rom-weaver",
    },
    "convert-files": {
      description:
        "Converta ISO ou BIN/CUE para CHD, ISO para RVZ ou CHD, RVZ, Z3DS e arquivos compactados de volta para arquivos brutos, e saves, localmente. Sem uploads.",
      title: "Converta ROMs online: CHD, RVZ, ISO e Z3DS | rom-weaver",
    },
    "extract-files": {
      description:
        "Extraia arquivos de ZIP, 7z e RAR, imagens de disco CHD e RVZ, e ROMs de 3DS Z3DS ou ZCCI localmente no navegador. Sem uploads.",
      title: "Conversor RVZ para ISO e CHD para ISO | rom-weaver",
    },
    "identify-rom": {
      description:
        "Identifique ROMs ou confira hashes CRC32, MD5 e SHA-1 com dumps conhecidos. Encontre jogos, regiões, revisões e códigos de trapaça. Sem uploads.",
      title: "Identificador de ROM e verificador de hash | rom-weaver",
    },
    "apply-rom-patches": {
      description:
        "Solte uma ROM e um patch IPS juntos no navegador sem uploads. Teste arquivos de exemplo. Adicione códigos de trapaça ou aplique BPS, UPS, xdelta e PPF.",
      title: "Patcher de ROM online: BPS, IPS, UPS e PPF | rom-weaver",
    },
    "trim-rom": {
      description:
        "Corte o preenchimento não usado de ROMs NDS, GBA, 3DS e XISO de Xbox, ou restaure ao tamanho completo, localmente no navegador. Sem uploads.",
      title: "Corte ROMs online: NDS, GBA, 3DS e Xbox | rom-weaver",
    },
    "ppf-undo": {
      description:
        "Desfaça um patch PPF3 usando seus bytes originais armazenados e baixe uma ROM restaurada. Requer o patch exato com dados de desfazer. Sem uploads.",
      title: "Desfaça patches PPF online | rom-weaver",
    },
    "create-m3u-playlist": {
      description:
        "Crie uma playlist M3U para um jogo multi-disco localmente. Renomeie os discos, organize os arquivos para seu frontend e baixe um ZIP. Sem uploads.",
      title: "Crie playlists M3U para jogos multi-disco | rom-weaver",
    },
    "rom-save-editor": {
      description:
        "Edite saves compatíveis, incluindo Pokémon, Zelda e Super Mario World, localmente no navegador. Checksums são recalculados ao exportar. Sem uploads.",
      title: "Editor de saves: Pokémon, Zelda e mais | rom-weaver",
    },
    "rom-emulator": {
      description:
        "Emule ROMs com EmulatorJS: NES, SNES, GBA, N64, DS, 3DS, GameCube, Wii, PS1, PS2, PSP, Saturn, Atari, PC Engine, Neo Geo Pocket e mais. Sem uploads.",
      title: "Emulador de ROM online: jogue e teste ROMs | rom-weaver",
    },
    "apply-cheats": {
      description:
        "Aplique códigos de trapaça compatíveis em arquivos ROM localmente no navegador e baixe a ROM modificada. Sem uploads ou conta.",
      title: "Aplique códigos de trapaça em ROMs online | rom-weaver",
    },
    "create-rom-cheat-patch": {
      description:
        "Crie um patch de ROM a partir de códigos de trapaça compatíveis localmente no navegador. Escolha um formato de patch e baixe sem enviar sua ROM.",
      title: "Crie patches de ROM a partir de códigos | rom-weaver",
    },
    "convert-save": {
      description:
        "Converta saves entre formatos de emulador e flashcart, como DSV, SPS, SRM e SAV, ou altere o tamanho de um save localmente no navegador. Sem uploads.",
      title: "Converta saves: SAV, SRM e DSV online | rom-weaver",
    },
  },
});

export { WORKFLOW_SEO_LOCALES };
