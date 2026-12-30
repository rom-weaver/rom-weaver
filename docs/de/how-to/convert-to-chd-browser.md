# ISO oder BIN/CUE in CHD umwandeln

Komprimiere ISO- oder BIN/CUE-Disc-Images mit diesem CHD-Konverter lokal im Browser, ohne Dateien hochzuladen und ohne Konto.

<!-- START doctoc -->
## Table of contents

- [Disc hinzufügen](#disc-hinzuf%C3%BCgen)
- [CHD erstellen](#chd-erstellen)
- [BIN/CUE-Disc in CHD umwandeln](#bincue-disc-in-chd-umwandeln)
- [Wenn die Umwandlung fehlschlägt](#wenn-die-umwandlung-fehlschl%C3%A4gt)
- [Kompatibilität und Speicher prüfen](#kompatibilit%C3%A4t-und-speicher-pr%C3%BCfen)

<!-- END doctoc -->

## Disc hinzufügen

1. Öffne [Komprimieren](https://rom-weaver.com/compress-files?output=chd).
2. Füge die `.iso`-Datei oder die `.cue`- bzw. `.gdi`-Datei mit allen genannten Track-Dateien hinzu.
3. Behalte in **Eingaben** nur die Dateien dieser Disc.

Auf dieser Seite nutzt du **ISO- oder CUE/BIN-Disc wählen** oder legst die Disc hier ab. Eine ISO oder eine Cue-Datei mit allen genannten Tracks öffnet Komprimieren. **CHD** wird ausgewählt, sobald die Dateien dafür ausreichen. Das gilt auch, wenn du Komprimieren über die Links auf dieser Seite öffnest. Eine andere **Ausgabe**-Wahl von dir bleibt erhalten. Eine einzelne `.bin` öffnet ebenfalls Komprimieren; die App fragt nach der `.cue`-Datei und allen weiteren Tracks. **CHD** wird ausgewählt, sobald alle hinzugefügt sind.

Füge für eine CD die Audio-Tracks mit hinzu. Siehe [BIN/CUE-Disc in CHD umwandeln](#bincue-disc-in-chd-umwandeln).

Für eine einzelne ISO- oder BIN-Datei verlangt **CHD** ganze Sektoren von 2048 oder 2352 Bytes. Eine einzelne BIN-Datei muss außerdem die [Inhaltsprüfung für CDs](../../reference/formats.md#container-and-compression-formats) (auf Englisch) bestehen. Eine Kartuschen-BIN bietet nur **ZIP** und **7z**. BIN in ISO umzubenennen konvertiert die Sektoren nicht.

Wenn die ISO-Größe diese Prüfung nicht besteht, kannst du trotzdem **ZIP** oder **7z** wählen. Erkannte GameCube- und Wii-Images bieten zusätzlich **RVZ** an, auch wenn sie gekürzt sind.

**Komprimieren** erstellt CHDs nur aus CD-, GD-ROM- und DVD-Images. Andere Disc-Image-Erweiterungen können in **ZIP**- oder **7z**-Archive gelegt werden.

Für Festplatten- oder rohe BIN-Images wähle **CHD** als Ausgabe unter **Anwenden** oder **Weave**. Für andere Eingaben siehe die [native Komprimierung](../../how-to/work-with-archives.md#compress-a-rom-or-disc-image-instead) und die [Formatreferenz](../../reference/formats.md) (beide auf Englisch).

## CHD erstellen

1. Wähle in **Ausgabe** den Eintrag **CHD**.
2. Behalte den Namen vor `.chd` bei oder gib einen neuen Namen ohne Endung ein.
3. Behalte die Standard-Codecs bei oder öffne **Optionen**, um die Komprimierungseinstellungen zu ändern.
4. Wähle **Komprimieren und herunterladen** und warte auf das Ergebnis.
5. Die `.chd`-Datei wird heruntergeladen, sobald sie fertig ist. Falls sie nicht gespeichert wurde, wähle **Herunterladen**.

Die Ausgabeauswahl bietet CHD nur für kompatible Disc-Eingaben an. Eine geänderte Dateiendung konvertiert die Disc nicht.

Für ein Image in ZIP oder 7z füge das Archiv zu Komprimieren hinzu. Wähle die ISO oder das vollständige CUE/BIN-Set und wähle dann **1 Datei hinzufügen** beziehungsweise **N Dateien hinzufügen**.

## BIN/CUE-Disc in CHD umwandeln

Ein CD-Dump besteht oft aus einer `.cue`-Datei und einer `.bin`-Datei pro Track. Eine Disc mit zwei Tracks sieht so aus:

- `game.cue`
- `game (Track 1).bin`
- `game (Track 2).bin`

Füge alle drei Dateien unter **Eingaben** hinzu und wähle **CHD**. Gib `game` als Ausgabedateinamen ein und wähle **Komprimieren und herunterladen**. Beide Tracks werden in `game.chd` heruntergeladen.

Wenn die Cue-Datei nur eine einzige `.bin` nennt, füge nur diese Datei und die `.cue` hinzu.

Die Cue-Datei nennt und ordnet die Tracks. Wenn **CHD** fehlt, prüfe die Dateien unter **Eingaben**.

- Füge jeden Track hinzu, den die Cue-Datei nennt.
- Stelle umbenannte Tracks wieder auf den Namen in der Cue-Datei zurück. Groß- und Kleinschreibung sowie Ordner werden ignoriert.
- Benenne Tracks mit gleichem Basisnamen eindeutig um und passe die Cue-Datei an.
- Entferne eine zweite Cue-Datei und alle Dateien, die von der Cue-Datei nicht genannt werden.
- Füge die `.cue` hinzu, wenn du nur eine `.bin` hinzugefügt hast.

## Wenn die Umwandlung fehlschlägt

| Was du siehst | Was du tun kannst |
| --- | --- |
| **CHD** fehlt in **Ausgabe** | Prüfe für eine CD die [Cue-Datei und ihre Tracks](#bincue-disc-in-chd-umwandeln). Bei einer ISO muss die Größe eine ganze Zahl von 2048- oder 2352-Byte-Sektoren sein; eine unvollständige Kopie kann deshalb fehlschlagen. |
| Eine `.bin` bietet nur **ZIP** und **7z** | Füge die zugehörige `.cue` hinzu. Eine Kartuschen-BIN kann keine CHD werden. |
| Die Seite meldet zu wenig Speicher oder Speicherplatz | Schließe andere speicherhungrige Tabs, gib Speicherplatz frei oder nutze die [native Komprimierung](../../how-to/work-with-archives.md#create-a-chd-from-a-cuebin-set) (auf Englisch). |

## Kompatibilität und Speicher prüfen

CHD kann den Speicherbedarf einer Disc verringern und das Disc-Layout erhalten. Die Emulator-Unterstützung hängt vom System und von der Emulator-Version ab.

Reserve Platz für Quelle, zwischengespeicherte Tracks, Ausgabe und Download. Speichergrenzen und Arbeitsspeicher unterscheiden sich je Gerät; die Einsparung durch die Komprimierung ist nicht garantiert. Bei wiederholten Speicher- oder Speicherplatzfehlern nutze die [native Komprimierung](../../how-to/work-with-archives.md#create-a-chd-from-a-cuebin-set) (auf Englisch).

Bevor du die Quellen löschst, extrahiere die CHD und teste sie im Emulator. Vergleiche DVD-ISO-Prüfsummen mit [Prüfsumme berechnen](https://rom-weaver.com/file-checksum); vergleiche CD-Tracks nur bei gleichem Aufteilen oder Zusammenführen der BIN-Dateien. Das [Tutorial zur synthetischen Disc](../../tutorials/patch-compressed-disc.md) (auf Englisch) liefert bekannte Bytes zum Üben.

Um ein PS2-Spiel zuerst zu ändern, [patche die Disc](../../how-to/patch-ps2-games-browser.md) (auf Englisch); Anwenden kann sie als CHD speichern.

Für den umgekehrten Weg folge [CHD in ISO, BIN/CUE oder GDI umwandeln](extract-chd-browser.md). [Komprimierungsformate vergleichen](../../explanation/compression-formats.md) (auf Englisch) vergleicht CHD mit RVZ und Archiven.
