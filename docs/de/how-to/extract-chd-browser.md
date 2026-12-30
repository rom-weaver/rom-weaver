# CHD in ISO, BIN/CUE oder GDI umwandeln

Entpacke CHD direkt im Browser, ohne Upload. DVDs ergeben ISO, CDs BIN/CUE. Dreamcast-GD-ROMs ergeben BIN/CUE oder per **BIN nach Track aufteilen** GDI.

<!-- START doctoc -->
## Table of contents

- [Disc extrahieren](#disc-extrahieren)
- [Disc-Dateien herunterladen](#disc-dateien-herunterladen)
- [Wenn die Umwandlung fehlschlägt](#wenn-die-umwandlung-fehlschl%C3%A4gt)
- [Ergebnis und Speicher prüfen](#ergebnis-und-speicher-pr%C3%BCfen)

<!-- END doctoc -->

## Disc extrahieren

1. Öffne [Extrahieren](https://rom-weaver.com/extract-files).
2. Füge eine `.chd`-Datei unter **Archiv** hinzu, wähle sie mit **CHD- oder RVZ-Datei wählen** auf dieser Seite oder lege sie hier ab, um Extrahieren damit zu öffnen.
3. Warte, bis die extrahierten Dateien unter **Dateien** erscheinen. Eine CD oder GD-ROM ergibt eine BIN-Datei und eine CUE-Datei.
4. Für eine BIN-Datei pro Track öffne **Optionen** unter **Dateien**. Schalte **BIN nach Track aufteilen** ein. Eine GD-ROM ergibt dann eine GDI-Datei mit Track-Dateien.

Extrahieren akzeptiert jeweils nur ein Archiv oder ein Disc-Image. Brich über die Fortschrittsleiste ab; mit **Erneut extrahieren** startest du neu.

## Disc-Dateien herunterladen

1. Wähle für eine DVD die ISO aus und klicke auf **1 Datei herunterladen**.
2. Wähle für eine CD oder GD-ROM die Sheet-Datei und alle Tracks aus.
3. Wähle für mehrere Dateien **N Dateien als ZIP herunterladen**.
4. Wenn das ZIP erstellt ist, speichert es der Browser. Falls nicht, wähle **`<Name>.zip` herunterladen**.
5. Entpacke das ZIP, bevor du die Disc im Emulator öffnest.

Bewahre die CUE- oder GDI-Datei und alle Tracks mit ihren ursprünglichen Dateinamen zusammen auf. Verwende die Ausgabe unter **Dateien**. Nicht jede CHD lässt sich in ISO umwandeln; das Umbenennen von BIN in ISO konvertiert die Sektoren nicht.

## Wenn die Umwandlung fehlschlägt

| Was du siehst | Was du tun kannst |
| --- | --- |
| **ist kein Archiv und kein Disc-Image, das Extrahieren öffnen kann** | Die Datei ist innen keine CHD, egal was der Name sagt. Besorge die ursprüngliche `.chd` erneut. |
| Die CHD lässt sich nicht öffnen | Meist ist die Datei unvollständig. Vergleiche Größe oder Prüfsumme mit der Quelle und kopiere oder lade sie erneut herunter. |
| Du erwartest eine ISO, erhältst aber BIN/CUE | Die CHD enthält eine CD, keine DVD. Öffne die `.cue`-Datei im Emulator. |
| Die Seite meldet zu wenig Speicher oder Speicherplatz | Schließe andere speicherhungrige Tabs, gib Speicherplatz frei oder nutze die [native Extraktion](../../how-to/work-with-archives.md#extract-a-chd) (auf Englisch). |

## Ergebnis und Speicher prüfen

Reserve genug Platz für die unkomprimierte Disc, den Arbeitsspeicher des Browsers und den Download. Speichergrenzen und Arbeitsspeicher unterscheiden sich je Gerät. Lass diese Seite offen, bis der Download abgeschlossen ist. Bei wiederholten Speicher- oder Speicherplatzfehlern nutze die [native Extraktion](../../how-to/work-with-archives.md#extract-a-chd) (auf Englisch).

Das [Tutorial zur synthetischen Disc](../../tutorials/patch-compressed-disc.md) (auf Englisch) liefert ein sicheres Beispiel: Nach seinen beiden Patches hat die zusammengeführte BIN-Datei (**BIN nach Track aufteilen** aus) 32.768 Bytes mit dem SHA-1 `ebce631d802abe7c450e3f6cb658f9679701fdd6`. Prüfe die extrahierte BIN-Datei mit [Prüfsumme berechnen](https://rom-weaver.com/file-checksum), nicht die CHD- oder CUE-Datei. Dieses winzige Beispiel prüft keine mehrgigabyte großen Discs.

Prüfe für deine Disc, ob alle Tracks vorhanden sind, und teste sie im Emulator, bevor du die CHD löschst. Dass eine CD BIN/CUE statt ISO ergibt, ist erwartet.

Für einen Patch auf einer PS2-Disc musst du sie nicht vorher entpacken: [Patche das PS2-Spiel](../../how-to/patch-ps2-games-browser.md) (auf Englisch) direkt als CHD.

Zum erneuten Komprimieren der Disc nutze den [CHD-Konverter](convert-to-chd-browser.md) oder folge [BIN/CUE in CHD umwandeln](convert-to-chd-browser.md). Für andere Eingaben folge [Dateien extrahieren](../../how-to/extract-files-browser.md) (auf Englisch).
