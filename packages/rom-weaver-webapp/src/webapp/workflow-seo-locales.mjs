/**
 * Localized SEO title and description for every indexed tool and landing route.
 * Each locale holds a title then a description per indexed route slug, in
 * `WORKFLOW_SEO_ROUTE_SLUGS` order. `scripts/seo-html.test.mjs` enforces
 * 60-character titles and 100-155-character descriptions.
 */
const WORKFLOW_SEO_ROUTE_SLUGS = Object.freeze([
  "",
  "weave-rom-patches",
  "create-rom-patch",
  "file-checksum",
  "compress-files",
  "convert-files",
  "extract-files",
  "identify-rom",
  "apply-rom-patches",
  "trim-rom",
  "ppf-undo",
  "create-m3u-playlist",
  "rom-save-editor",
  "rom-emulator",
  "apply-cheats",
  "create-rom-cheat-patch",
  "convert-save",
]);

const WORKFLOW_SEO_TEXT = Object.freeze({
  es: `
ROM Weaver: Parcheador y kit de ROM en línea
Parcheador y kit de ROM gratis en línea: aplica BPS, IPS, UPS y xdelta, convierte CHD o RVZ a ISO e identifica ROMs localmente. Sin subidas.
Empaqueta parches de ROM en un tejido | ROM Weaver
Agrupa varios parches de ROM, su orden y sus sumas de verificación en un tejido local en tu navegador y aplícalo con verificación. Sin subidas.
Crea parches de ROM en línea | ROM Weaver
Crea parches BPS, IPS, IPS32, UPS, xdelta, VCDIFF, PPF y más en línea desde ROMs modificados o códigos de truco compatibles. Sin subidas.
Calculadora CRC32, MD5 y SHA online | ROM Weaver
Calcula CRC32, MD5, SHA-1, SHA-256 y hashes de RetroAchievements (RA) localmente en tu navegador. Comprueba ROMs o archivos contra hashes esperados.
ISO a CHD y RVZ: comprime ROMs online | ROM Weaver
Convierte ISO, BIN/CUE o GDI a CHD, ISO de GameCube/Wii a RVZ y ROMs de 3DS a Z3DS/ZCCI localmente en tu navegador, además de ZIP y 7z. Sin subidas.
Convierte ROMs online: CHD, RVZ, ISO y Z3DS | ROM Weaver
Convierte ISO o BIN/CUE a CHD, ISO a RVZ o CHD, RVZ, Z3DS y archivos comprimidos de vuelta a archivos sin procesar, y partidas, localmente. Sin subidas.
Conversor RVZ a ISO y CHD a ISO online | ROM Weaver
Convierte RVZ a ISO y CHD a ISO, BIN/CUE o GDI localmente en tu navegador. Extrae ZIP, 7z, RAR y ROMs de 3DS Z3DS o ZCCI. Sin subidas.
Identificador de ROMs y sumas de verificación | ROM Weaver
Identifica ROMs o compara hashes CRC32, MD5 y SHA-1 con volcados conocidos. Encuentra juegos, regiones y revisiones, y revisa trucos. Sin subidas.
Parcheador de ROM online: BPS, IPS, UPS y PPF | ROM Weaver
Suelta una ROM y un parche IPS juntos en tu navegador sin subidas. Prueba archivos de ejemplo. Añade trucos compatibles o aplica BPS, UPS, xdelta y PPF.
Recorta ROMs online: NDS, GBA, 3DS y Xbox | ROM Weaver
Recorta el relleno no usado de ROMs NDS, GBA, 3DS y XISO de Xbox, o restaura el relleno al tamaño completo, localmente en tu navegador. Sin subidas.
Deshaz parches PPF online | ROM Weaver
Deshaz un parche PPF3 usando sus bytes originales guardados y descarga una ROM restaurada. Requiere el parche exacto con datos de deshacer. Sin subidas.
Crea listas M3U para juegos multidisco | ROM Weaver
Crea una lista M3U para un juego multidisco localmente. Renombra los discos, ordena los archivos para tu frontend y descarga un ZIP. Sin subidas.
Editor de partidas: Pokémon, Zelda y más | ROM Weaver
Edita partidas compatibles, incluidas Pokémon, Zelda y Super Mario World, localmente en tu navegador. Las sumas se recalculan al exportar. Sin subidas.
Emulador de ROM online: juega y prueba ROMs | ROM Weaver
Emula ROMs con EmulatorJS: NES, SNES, GBA, N64, DS, 3DS, GameCube, Wii, PS1, PS2, PSP, Saturn, Atari, PC Engine, Neo Geo Pocket y más. Sin subidas.
Aplica códigos de trucos a ROMs online | ROM Weaver
Aplica códigos de truco compatibles a archivos ROM localmente en tu navegador y descarga la ROM modificada. Sin subidas ni cuenta.
Crea parches de ROM desde códigos de truco | ROM Weaver
Crea un parche de ROM a partir de códigos de truco compatibles localmente en tu navegador. Elige un formato de parche y descarga sin subir tu ROM.
Convierte partidas: SAV, SRM y DSV online | ROM Weaver
Convierte partidas entre formatos de emulador y flashcart, como DSV, SPS, SRM y SAV, o cambia el tamaño de una partida en tu navegador. Sin subidas.
`,
  de: `
ROM Weaver: Online-ROM-Patcher und Toolkit
Kostenlos: ROM-Patcher und Toolkit. BPS-, IPS-, UPS- und xdelta-Patches anwenden, CHD oder RVZ zu ISO wandeln und ROMs lokal identifizieren. Ohne Upload.
Mehrere ROM-Patches zu einem Weave bündeln | ROM Weaver
Mehrere ROM-Patches, ihre Reihenfolge und Prüfsummen lokal im Browser zu einem Weave bündeln und mit Prüfung anwenden. Ohne Upload.
ROM-Patches online erstellen | ROM Weaver
Erstelle BPS-, IPS-, IPS32-, UPS-, xdelta-, VCDIFF-, PPF- und weitere ROM-Patches online aus geänderten ROMs oder unterstützten Cheat-Codes. Ohne Upload.
CRC32-, MD5- & SHA-Prüfsummen online | ROM Weaver
Berechne CRC32, MD5, SHA-1, SHA-256 und RetroAchievements-Hashes (RA) lokal im Browser. Prüfe ROMs oder Dateien gegen erwartete Prüfsummen.
ISO zu CHD & RVZ: ROMs online komprimieren | ROM Weaver
ISO, BIN/CUE oder GDI zu CHD, GameCube-/Wii-ISO zu RVZ und 3DS-ROMs zu Z3DS/ZCCI lokal im Browser umwandeln, dazu ZIP und 7z. Ohne Upload.
ROMs online umwandeln: CHD, RVZ, ISO & Z3DS | ROM Weaver
ISO oder BIN/CUE zu CHD, ISO zu RVZ oder CHD, RVZ, Z3DS und Archive zurück in Rohdateien umwandeln, dazu Spielstände, lokal im Browser. Ohne Upload.
RVZ zu ISO & CHD zu ISO Konverter online | ROM Weaver
RVZ zu ISO und CHD zu ISO, BIN/CUE oder GDI lokal im Browser umwandeln. ZIP-, 7z- und RAR-Archive sowie Z3DS/ZCCI-3DS-ROMs extrahieren. Ohne Upload.
ROM-Identifikator & Prüfsummenprüfer online | ROM Weaver
Identifiziere ROMs oder prüfe CRC32-, MD5- und SHA-1-Hashes gegen bekannte Dumps. Finde Spiele, Regionen, Revisionen und Cheat-Codes. Ohne Upload.
ROM-Patcher online: BPS, IPS, UPS & PPF | ROM Weaver
ROM und IPS-Patch ohne Upload im Browser ablegen. Beispieldateien testen. Unterstützte Cheat-Codes hinzufügen oder BPS, UPS, xdelta und PPF anwenden.
ROMs online kürzen: NDS, GBA, 3DS & Xbox | ROM Weaver
Ungenutztes Padding aus Nintendo DS-, GBA-, 3DS- und Xbox-XISO-ROMs entfernen oder Padding auf volle Größe wiederherstellen, lokal im Browser. Ohne Upload.
PPF-Patches online rückgängig machen | ROM Weaver
PPF3-Patch mit gespeicherten Originalbytes rückgängig machen und eine ROM lokal im Browser wiederherstellen. Braucht den Patch mit Undo-Daten. Ohne Upload.
M3U-Playlists für Multi-Disc-Spiele | ROM Weaver
Erstelle eine M3U-Playlist für ein Multi-Disc-Spiel lokal im Browser. Benenne Discs um, ordne die Dateien für dein Frontend und lade eine ZIP. Ohne Upload.
Savegame-Editor online: Pokémon, Zelda & mehr | ROM Weaver
Bearbeite unterstützte Spielstände wie Pokémon, Zelda und Super Mario World lokal im Browser. Prüfsummen werden beim Export neu berechnet. Ohne Upload.
ROM-Emulator online: ROMs spielen & testen | ROM Weaver
ROMs mit EmulatorJS emulieren: NES, SNES, GBA, N64, DS, 3DS, GameCube, Wii, PS1, PS2, PSP, Saturn, Atari, PC Engine, Neo Geo Pocket und mehr. Ohne Upload.
Cheat-Codes online auf ROMs anwenden | ROM Weaver
Unterstützte Cheat-Codes lokal im Browser auf ROM-Dateien anwenden und die geänderte ROM herunterladen. Ohne Upload und ohne Konto.
ROM-Patches aus Cheat-Codes erstellen | ROM Weaver
Erstelle einen ROM-Patch aus unterstützten Cheat-Codes lokal im Browser. Wähle ein Patch-Format und lade den Patch herunter, ohne deine ROM hochzuladen.
Spielstände umwandeln: SAV, SRM & DSV | ROM Weaver
Spielstände zwischen Emulator- und Flashcart-Formaten wie DSV, SPS, SRM und SAV umwandeln oder ihre Größe lokal im Browser ändern. Ohne Upload.
`,
  "pt-br": `
ROM Weaver: Patcher de ROM e kit online
Patcher e kit de ROM grátis online: aplique patches BPS, IPS, UPS e xdelta, converta CHD ou RVZ para ISO e identifique ROMs localmente. Sem uploads.
Junte vários patches de ROM em um weave | ROM Weaver
Agrupe vários patches de ROM, sua ordem e somas de verificação em um weave local no navegador e aplique com verificação. Sem uploads.
Crie patches de ROM online | ROM Weaver
Crie patches BPS, IPS, IPS32, UPS, xdelta, VCDIFF, PPF e outros online a partir de ROMs modificadas ou códigos de trapaça compatíveis. Sem uploads.
Calculadora CRC32, MD5 e SHA online | ROM Weaver
Calcule CRC32, MD5, SHA-1, SHA-256 e hashes do RetroAchievements (RA) localmente no navegador. Verifique ROMs ou arquivos contra hashes esperados.
ISO para CHD e RVZ: comprima ROMs | ROM Weaver
Converta ISO, BIN/CUE ou GDI para CHD, ISO de GameCube/Wii para RVZ e ROMs de 3DS para Z3DS/ZCCI localmente no navegador, além de ZIP e 7z. Sem uploads.
Converta ROMs online: CHD, RVZ, ISO e Z3DS | ROM Weaver
Converta ISO ou BIN/CUE para CHD, ISO para RVZ ou CHD, RVZ, Z3DS e arquivos compactados de volta para arquivos brutos, e saves, localmente. Sem uploads.
Conversor RVZ para ISO e CHD para ISO | ROM Weaver
Converta RVZ para ISO e CHD para ISO, BIN/CUE ou GDI localmente no navegador. Extraia arquivos ZIP, 7z, RAR e ROMs de 3DS Z3DS ou ZCCI. Sem uploads.
Identificador de ROM e verificador de hash | ROM Weaver
Identifique ROMs ou confira hashes CRC32, MD5 e SHA-1 com dumps conhecidos. Encontre jogos, regiões, revisões e códigos de trapaça. Sem uploads.
Patcher de ROM online: BPS, IPS, UPS e PPF | ROM Weaver
Solte uma ROM e um patch IPS juntos no navegador sem uploads. Teste arquivos de exemplo. Adicione códigos de trapaça ou aplique BPS, UPS, xdelta e PPF.
Corte ROMs online: NDS, GBA, 3DS e Xbox | ROM Weaver
Corte o preenchimento não usado de ROMs NDS, GBA, 3DS e XISO de Xbox, ou restaure ao tamanho completo, localmente no navegador. Sem uploads.
Desfaça patches PPF online | ROM Weaver
Desfaça um patch PPF3 usando seus bytes originais armazenados e baixe uma ROM restaurada. Requer o patch exato com dados de desfazer. Sem uploads.
Crie playlists M3U para jogos multi-disco | ROM Weaver
Crie uma playlist M3U para um jogo multi-disco localmente. Renomeie os discos, organize os arquivos para seu frontend e baixe um ZIP. Sem uploads.
Editor de saves: Pokémon, Zelda e mais | ROM Weaver
Edite saves compatíveis, incluindo Pokémon, Zelda e Super Mario World, localmente no navegador. Checksums são recalculados ao exportar. Sem uploads.
Emulador de ROM online: jogue e teste ROMs | ROM Weaver
Emule ROMs com EmulatorJS: NES, SNES, GBA, N64, DS, 3DS, GameCube, Wii, PS1, PS2, PSP, Saturn, Atari, PC Engine, Neo Geo Pocket e mais. Sem uploads.
Aplique códigos de trapaça em ROMs online | ROM Weaver
Aplique códigos de trapaça compatíveis em arquivos ROM localmente no navegador e baixe a ROM modificada. Sem uploads ou conta.
Crie patches de ROM a partir de códigos | ROM Weaver
Crie um patch de ROM a partir de códigos de trapaça compatíveis localmente no navegador. Escolha um formato de patch e baixe sem enviar sua ROM.
Converta saves: SAV, SRM e DSV online | ROM Weaver
Converta saves entre formatos de emulador e flashcart, como DSV, SPS, SRM e SAV, ou altere o tamanho de um save localmente no navegador. Sem uploads.
`,
  id: `
ROM Weaver: Patch ROM & toolkit online
Patcher dan toolkit ROM gratis online: terapkan patch BPS, IPS, UPS, dan xdelta, ubah CHD atau RVZ ke ISO, dan kenali ROM secara lokal. Tanpa unggahan.
Gabungkan beberapa patch ROM jadi weave | ROM Weaver
Gabungkan beberapa patch ROM, urutannya, dan checksum menjadi satu weave secara lokal di browser Anda, lalu terapkan dengan verifikasi. Tanpa unggahan.
Buat patch ROM online | ROM Weaver
Buat patch ROM BPS, IPS, IPS32, UPS, xdelta, VCDIFF, PPF, dan lainnya secara online dari ROM atau kode cheat yang didukung. Tanpa unggahan.
Kalkulator checksum CRC32, MD5 & SHA | ROM Weaver
Hitung hash CRC32, MD5, SHA-1, SHA-256, dan RetroAchievements (RA) secara lokal di browser. Periksa ROM atau berkas terhadap hash yang diharapkan.
ISO ke CHD & RVZ: kompres ROM online | ROM Weaver
Ubah ISO, BIN/CUE, atau GDI ke CHD, ISO GameCube/Wii ke RVZ, dan ROM 3DS ke Z3DS/ZCCI secara lokal di browser, plus ZIP dan 7z. Tanpa unggahan.
Konversi ROM online: CHD, RVZ, ISO & Z3DS | ROM Weaver
Ubah ISO atau BIN/CUE ke CHD, ISO ke RVZ, atau CHD, RVZ, Z3DS, dan arsip kembali ke berkas mentah, plus save game, secara lokal di browser. Tanpa unggahan.
Konverter RVZ ke ISO & CHD ke ISO | ROM Weaver
Ekstrak berkas dari arsip ZIP, 7z, dan RAR, citra cakram CHD dan RVZ, serta ROM 3DS Z3DS atau ZCCI secara lokal di browser. Tanpa unggahan.
Pengenal ROM & pemeriksa checksum online | ROM Weaver
Kenali ROM atau cocokkan hash CRC32, MD5, dan SHA-1 dengan dump dikenal. Temukan game, wilayah, revisi, dan kode cheat. Tanpa unggahan.
Patch ROM online: BPS, IPS, UPS & PPF | ROM Weaver
Letakkan ROM dan patch IPS bersama di browser tanpa unggahan. Coba berkas contoh. Tambahkan kode cheat atau terapkan BPS, UPS, xdelta, dan PPF.
Pangkas ROM online: NDS, GBA, 3DS & Xbox | ROM Weaver
Pangkas padding tak terpakai dari ROM NDS, GBA, 3DS, dan XISO Xbox, atau kembalikan ke ukuran penuh, secara lokal di browser. Tanpa unggahan.
Batalkan patch PPF online | ROM Weaver
Batalkan patch PPF3 memakai byte asli tersimpan dan unduh ROM yang dipulihkan secara lokal di browser. Perlu patch dengan data undo. Tanpa unggahan.
Buat playlist M3U untuk game multi-cakram | ROM Weaver
Buat playlist M3U untuk game multi-cakram secara lokal di browser. Ganti nama cakram, atur berkas untuk frontend Anda, dan unduh ZIP. Tanpa unggahan.
Editor save: Pokémon, Zelda & lainnya | ROM Weaver
Edit save game yang didukung, termasuk Pokémon, Zelda, dan Super Mario World, secara lokal di browser. Checksum dihitung ulang saat ekspor. Tanpa unggahan.
Emulator ROM online: mainkan & uji ROM | ROM Weaver
Emulasikan ROM dengan EmulatorJS: NES, SNES, GBA, N64, DS, 3DS, GameCube, Wii, PS1, PS2, PSP, Saturn, Atari, dan banyak lagi. Tanpa unggahan.
Terapkan kode cheat ke ROM online | ROM Weaver
Terapkan kode cheat yang didukung ke berkas ROM secara lokal di browser dan unduh ROM yang dimodifikasi. Tanpa unggahan atau akun.
Buat patch ROM dari kode cheat | ROM Weaver
Buat patch ROM dari kode cheat yang didukung secara lokal di browser. Pilih format patch dan unduh patch tanpa mengunggah ROM Anda.
Konversi save game: SAV, SRM & DSV online | ROM Weaver
Ubah save game antarformat emulator dan flashcart, seperti DSV, SPS, SRM, dan SAV, atau ubah ukuran save secara lokal di browser. Tanpa unggahan.
`,
  fr: `
ROM Weaver : patcheur et boîte à outils ROM
Patcheur et boîte à outils ROM gratuits en ligne : patchs BPS, IPS, UPS et xdelta, CHD ou RVZ en ISO et identification locale des ROM. Sans envoi.
Regrouper plusieurs patchs ROM en weave | ROM Weaver
Regroupez plusieurs patchs ROM, leur ordre et leurs sommes de contrôle dans un weave local, puis appliquez-le avec vérification. Sans envoi.
Créer des patchs ROM en ligne | ROM Weaver
Créez des patchs ROM BPS, IPS, IPS32, UPS, xdelta, VCDIFF, PPF et autres en ligne depuis des ROM modifiées ou des codes de triche compatibles. Sans envoi.
Calculateur de checksums CRC32, MD5 et SHA | ROM Weaver
Calculez CRC32, MD5, SHA-1, SHA-256 et hachages RetroAchievements (RA) localement dans le navigateur. Vérifiez vos fichiers contre les hachages attendus.
ISO en CHD et RVZ : compresser des ROM | ROM Weaver
Convertissez ISO, BIN/CUE ou GDI en CHD, une ISO GameCube/Wii en RVZ et des ROM 3DS en Z3DS/ZCCI localement dans le navigateur, plus ZIP et 7z. Sans envoi.
Convertir des ROM : CHD, RVZ, ISO et Z3DS | ROM Weaver
Convertissez ISO ou BIN/CUE en CHD, ISO en RVZ, CHD, RVZ, Z3DS et archives en fichiers bruts, et sauvegardes, localement dans le navigateur. Sans envoi.
Convertisseur RVZ en ISO et CHD en ISO | ROM Weaver
Extrayez des fichiers d'archives ZIP, 7z et RAR, d'images disque CHD et RVZ et de ROM 3DS Z3DS ou ZCCI localement dans votre navigateur. Sans envoi.
Identifiant de ROM et vérificateur de hash | ROM Weaver
Identifiez une ROM ou vérifiez les hachages CRC32, MD5 et SHA-1 avec des dumps connus. Trouvez jeux, régions, révisions et codes de triche. Sans envoi.
Patcheur ROM en ligne : BPS, IPS, UPS et PPF | ROM Weaver
Déposez ROM et patch IPS dans le navigateur sans envoi. Essayez des fichiers d'exemple. Ajoutez des codes de triche ou appliquez BPS, UPS, xdelta et PPF.
Compresser des ROM : NDS, GBA, 3DS et Xbox | ROM Weaver
Supprimez le remplissage inutilisé des ROM NDS, GBA, 3DS et XISO Xbox, ou restaurez-le à taille complète, localement dans le navigateur. Sans envoi.
Annuler des patchs PPF en ligne | ROM Weaver
Annulez un patch PPF3 avec ses octets d'origine et téléchargez la ROM restaurée localement. Nécessite le patch exact avec données d'annulation. Sans envoi.
Créer des playlists M3U multi-disques | ROM Weaver
Créez une playlist M3U pour un jeu multi-disques dans le navigateur. Renommez les disques, classez les fichiers et téléchargez un ZIP. Sans envoi.
Éditeur de sauvegardes : Pokémon et Zelda | ROM Weaver
Modifiez des sauvegardes, dont Pokémon, Zelda et Super Mario World, dans le navigateur. Les checksums sont recalculés à l'export. Sans envoi.
Émulateur ROM en ligne : jouer et tester | ROM Weaver
Émulez des ROM avec EmulatorJS : NES, SNES, GBA, N64, DS, 3DS, GameCube, Wii, PS1, PS2, PSP, Saturn, Atari, PC Engine, Neo Geo Pocket et plus. Sans envoi.
Appliquer des codes de triche aux ROM en ligne | ROM Weaver
Appliquez des codes de triche compatibles à des fichiers ROM localement dans le navigateur et téléchargez la ROM modifiée. Sans envoi ni compte.
Créer un patch ROM depuis des codes de triche | ROM Weaver
Créez un patch ROM depuis des codes de triche compatibles dans le navigateur. Choisissez un format de patch et téléchargez-le sans envoyer votre ROM.
Convertir des sauvegardes : SAV, SRM et DSV | ROM Weaver
Convertissez des sauvegardes entre formats d'émulateur et de flashcart, comme DSV, SPS, SRM et SAV, ou changez leur taille dans le navigateur. Sans envoi.
`,
});

/** @type {Readonly<Record<string, Readonly<Record<string, { description: string, title: string }>>>>} */
const WORKFLOW_SEO_LOCALES = Object.freeze(
  Object.fromEntries(
    Object.entries(WORKFLOW_SEO_TEXT).map(([locale, text]) => {
      const lines = text.trim().split("\n");
      if (lines.length !== WORKFLOW_SEO_ROUTE_SLUGS.length * 2) {
        throw new Error(`Expected two SEO lines per workflow route for locale ${locale}`);
      }
      return [
        locale,
        Object.freeze(
          Object.fromEntries(
            WORKFLOW_SEO_ROUTE_SLUGS.map((slug, index) => [
              slug,
              Object.freeze({
                description: lines[index * 2 + 1] ?? "",
                title: lines[index * 2] ?? "",
              }),
            ]),
          ),
        ),
      ];
    }),
  ),
);

export { WORKFLOW_SEO_LOCALES };
