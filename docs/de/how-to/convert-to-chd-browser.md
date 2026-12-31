# ISO oder BIN/CUE in CHD umwandeln

Komprimiere ISO-, BIN/CUE- oder GDI-Disc-Images lokal im Browser zu CHD. Deine Disc bleibt auf deinem Gerät – ohne Uploads und ohne Konto.

<!-- START doctoc -->
## Table of contents

- [Disc hinzufügen](#disc-hinzuf%C3%BCgen)
- [CHD erstellen](#chd-erstellen)
- [BIN/CUE-Disc in CHD umwandeln](#bincue-disc-in-chd-umwandeln)
- [Wenn die Umwandlung fehlschlägt](#wenn-die-umwandlung-fehlschl%C3%A4gt)
- [Kompatibilität und Speicher prüfen](#kompatibilit%C3%A4t-und-speicher-pr%C3%BCfen)

<!-- END doctoc -->

## Disc hinzufügen

Um direkt hier zu starten, wähle **ISO- oder CUE/BIN-Disc wählen** auf dieser Seite oder lege deine Disc-Dateien hier ab. Diese Auswahl filtert `.iso`-, `.cue`- und `.bin`-Dateien. Für eine `.gdi`-Disc lege die `.gdi`-Datei samt allen Track-Dateien auf dieser Seite ab oder füge sie direkt in Komprimieren hinzu.

1. Öffne [Komprimieren](https://rom-weaver.com/compress-files?output=chd).
2. Füge deine `.iso`-Datei hinzu, oder die `.cue`- bzw. `.gdi`-Datei zusammen mit jeder darin genannten Track-Datei.
3. Behalte in **Eingaben** nur die Dateien dieser einen Disc.

Du kannst auch direkt ein `.zip`- oder `.7z`-Archiv hinzufügen, ohne es vorher zu entpacken. Wähle darin die ISO oder das vollständige CUE/BIN-Set aus und wähle dann **1 Datei hinzufügen** (oder **2 Dateien hinzufügen** usw.).

Wenn du eine einzelne `.bin`-Datei hinzufügst, fragt Komprimieren nach ihrer `.cue`-Datei und weiteren Track-Dateien. Sobald alle nötigen Dateien unter **Eingaben** liegen, wählt Komprimieren automatisch `.chd`, sofern du nicht bereits ein anderes Format gewählt hast.

Bei einer CD mit Musik oder Sprachausgabe füge unbedingt alle Audio-Tracks mit hinzu. Siehe [BIN/CUE-Disc in CHD umwandeln](#bincue-disc-in-chd-umwandeln) unten.

## CHD erstellen

1. Achte in **Ausgabe** darauf, dass `.chd` im Formatmenü gewählt ist.
2. Behalte den Namen neben `.chd` bei oder gib einen neuen Dateinamen ohne Endung ein.
3. Behalte die Standardeinstellungen bei oder öffne **Optionen**, um die Komprimierung anzupassen.
4. Wähle **Komprimieren und herunterladen** und warte, bis der Browser fertig ist.
5. Deine `.chd`-Datei wird heruntergeladen, sobald sie fertig ist. Falls sie nicht gespeichert wurde, wähle **Erneut herunterladen** (oder die Download-Schaltfläche mit dem Dateinamen).

CHD funktioniert nur mit vollständigen CD-, Dreamcast-GD-ROM- oder DVD-Disc-Images, nicht mit Kartuschendateien oder umbenannten `.bin`-Dateien. **Ausgabe** bietet `.chd` nur an, wenn **Eingaben** eine kompatible Disc enthält. Andere Eingaben bieten `.zip` oder `.7z` an (und `.rvz` für GameCube- oder Wii-Discs, auch wenn sie gekürzt sind).

Für Festplatten- oder rohe `.bin`-Images wähle `.chd` stattdessen als Ausgabe unter **Anwenden** oder **Weave**. Für andere Eingabetypen siehe die [native Komprimierung](../../how-to/work-with-archives.md#compress-a-rom-or-disc-image-instead) und die [Formatreferenz](../../reference/formats.md#container-and-compression-formats) (beide auf Englisch).

## BIN/CUE-Disc in CHD umwandeln

Eine Cue-Datei (`.cue`) ist eine einfache Textdatei, die die Track-Dateinamen einer Disc und ihre Reihenfolge auflistet. Ein CD-Dump mit zwei Tracks sieht oft so aus:

- `game.cue`
- `game (Track 1).bin`
- `game (Track 2).bin`

Füge alle drei Dateien unter **Eingaben** hinzu und wähle `.chd`. Gib `game` als Ausgabedateinamen ein und wähle **Komprimieren und herunterladen**. Beide Tracks werden in `game.chd` gepackt.

Wenn die Cue-Datei nur eine einzige `.bin`-Datei auflistet, füge nur diese `.bin` und die `.cue` hinzu.

Wenn `.chd` in **Ausgabe** fehlt, prüfe die Dateien unter **Eingaben**:

- Füge jede Track-Datei hinzu, die in der Cue-Datei steht.
- Stelle umbenannte Tracks wieder exakt auf den Namen in der `.cue`-Datei zurück (Groß- und Kleinschreibung sowie Ordner spielen keine Rolle).
- Wenn zwei Tracks denselben Basisnamen haben, benenne sie um und öffne die `.cue`-Datei im Texteditor (etwa Editor/Notepad oder TextEdit), um die aufgeführten `.bin`-Namen anzupassen.
- Entferne jede überzählige `.cue`-Datei und jede Datei, die in der Liste nicht vorkommt.
- Füge die `.cue`-Datei hinzu, wenn du nur eine `.bin`-Datei hinzugefügt hast.

## Wenn die Umwandlung fehlschlägt

| Was du siehst | Was du tun kannst |
| --- | --- |
| `.chd` fehlt in **Ausgabe** | Prüfe für eine CD die [Cue-Datei und ihre Tracks](#bincue-disc-in-chd-umwandeln). Bei einer ISO oder einzelnen BIN muss die Datei ein vollständiges Disc-Image sein (eine ganze Zahl von 2048- oder 2352-Byte-Disc-Sektoren) und die Disc-Prüfung in der [Formatreferenz](../../reference/formats.md#container-and-compression-formats) (auf Englisch) bestehen. Eine `.bin` in `.iso` umzubenennen wandelt sie nicht um. |
| Eine `.bin` bietet nur `.zip` und `.7z` | Füge ihre `.cue`-Datei hinzu. Kartuschen-`.bin`-Dateien können keine CHD werden. |
| Die Seite meldet zu wenig Speicher oder Speicherplatz | Schließe andere speicherhungrige Tabs, gib Speicherplatz frei oder nutze die [native Komprimierung](../../how-to/work-with-archives.md#create-a-chd-from-a-cuebin-set) (auf Englisch). |

## Kompatibilität und Speicher prüfen

CHD verkleinert Disc-Dateien und behält dabei das vollständige Disc-Layout. Die Emulator-Unterstützung hängt von Konsole und Emulator-Version ab.

Lass auf deinem Gerät freien Platz für die Quelldateien, den Arbeitsbereich des Browsers, die Ausgabedatei und den Download. Browser-Speichergrenzen und Arbeitsspeicher unterscheiden sich je Gerät, und Platzersparnis ist nicht garantiert. Bei wiederholten Speicher- oder Speicherplatzfehlern nutze die [native Komprimierung](../../how-to/work-with-archives.md#create-a-chd-from-a-cuebin-set) (auf Englisch).

Bevor du deine Original-Disc löschst, teste die `.chd` in deinem Emulator. Du kannst sie auch entpacken und DVD-ISO-Prüfsummen (digitale Fingerabdrücke) in [Datei-Prüfsumme](https://rom-weaver.com/file-checksum) vergleichen. Vergleiche CD-Track-Prüfsummen nur, wenn beide Kopien dasselbe Track-Layout nutzen (eine kombinierte `.bin` gegen getrennte `.bin`-Dateien pro Track).

Um den Ablauf zuerst gefahrlos auszuprobieren, probiere das [Tutorial zur synthetischen Disc](../../tutorials/patch-compressed-disc.md) (auf Englisch). Um ein PS2-Spiel vor dem Komprimieren zu patchen, [patche die Disc](../../how-to/patch-ps2-games-browser.md) (auf Englisch) und wähle `.chd` als Ausgabe.

Um eine CHD später wieder zu entpacken, folge [CHD in ISO, BIN/CUE oder GDI umwandeln](extract-chd-browser.md). [Komprimierungsformate vergleichen](../../explanation/compression-formats.md) (auf Englisch) vergleicht CHD mit RVZ und Archiven.
