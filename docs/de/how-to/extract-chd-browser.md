# CHD in ISO, BIN/CUE oder GDI umwandeln

Entpacke ein CHD-Disc-Image lokal im Browser zu ISO, BIN/CUE oder GDI – ganz ohne Uploads, Konto oder zusätzliche Software.

DVDs werden zu ISO entpackt. CDs werden zu BIN/CUE entpackt. Dreamcast-GD-ROMs werden standardmäßig zu BIN/CUE entpackt, oder zu GDI, wenn **BIN nach Track aufteilen** eingeschaltet ist.

<!-- START doctoc -->
## Table of contents

- [Disc extrahieren](#disc-extrahieren)
- [Disc-Dateien herunterladen](#disc-dateien-herunterladen)
- [Wenn die Umwandlung fehlschlägt](#wenn-die-umwandlung-fehlschl%C3%A4gt)
- [Ergebnis und Speicher prüfen](#ergebnis-und-speicher-pr%C3%BCfen)

<!-- END doctoc -->

## Disc extrahieren

Um direkt hier zu starten, wähle **CHD- oder RVZ-Datei wählen** auf dieser Seite oder lege deine `.chd`-Datei hier ab.

1. Oder öffne [Extrahieren](https://rom-weaver.com/extract-files) und füge eine `.chd`-Datei unter **Archiv** hinzu.
2. Warte, bis die entpackten Dateien unter **Dateien** erscheinen. Eine CD oder GD-ROM ergibt standardmäßig eine `.bin`- und eine `.cue`-Datei.
3. Bei Multi-Track-CDs oder Dreamcast-GD-ROMs erscheinen unter **Dateien** die **Optionen** mit **BIN nach Track aufteilen**. Lass die Option für die meisten CD-Emulatoren aus oder schalte sie ein, wenn dein Werkzeug oder Dreamcast-Emulator eine `.bin` pro Track (oder `.gdi`-Tracks) braucht.

Extrahieren verarbeitet jeweils nur ein Disc-Image. Du kannst über die Fortschrittsleiste abbrechen und mit **Erneut extrahieren** einen neuen Lauf mit geändertem Track-Layout starten.

## Disc-Dateien herunterladen

Alle entpackten Dateien sind standardmäßig ausgewählt.

1. Wähle für eine DVD (eine `.iso`-Datei) **1 Datei herunterladen**.
2. Lass für eine CD oder GD-ROM die `.cue`- oder `.gdi`-Datei und alle Track-Dateien ausgewählt und wähle dann die ZIP-Download-Schaltfläche (etwa **2 Dateien als ZIP herunterladen**).
3. Wenn das ZIP fertig ist, speichert es der Browser. Falls es nicht gespeichert wurde, wähle **`<Name>.zip` herunterladen**.
4. Entpacke die heruntergeladene ZIP-Datei, bevor du die Disc öffnest.
5. Öffne die `.iso`-, `.cue`- oder `.gdi`-Datei in deinem Emulator (keine `.bin`-Track-Datei).

Bewahre die `.cue`- oder `.gdi`-Datei und ihre Track-Dateien im selben Ordner mit ihren ursprünglichen Dateinamen auf. Nicht jede CHD kann zu einer ISO werden, und eine `.bin`-Datei in `.iso` umzubenennen funktioniert nicht.

## Wenn die Umwandlung fehlschlägt

| Was du siehst | Was du tun kannst |
| --- | --- |
| **ist kein Archiv und kein Disc-Image, das Extrahieren öffnen kann** | Die Datei ist innen keine gültige CHD, egal was ihr Dateiname sagt. Lade oder kopiere die ursprüngliche `.chd` erneut. |
| Die CHD lässt sich nicht öffnen | Meist ist die Datei unvollständig. Vergleiche Größe oder Prüfsumme (digitaler Fingerabdruck) mit der Quelle und kopiere oder lade sie erneut herunter. |
| Du erwartest eine ISO, erhältst aber BIN/CUE | Die CHD enthält ein CD-Spiel, keine DVD. Öffne die `.cue`-Datei in deinem Emulator. |
| Die Seite meldet zu wenig Speicher oder Speicherplatz | Schließe andere speicherhungrige Tabs, gib Speicherplatz frei oder nutze die [native Extraktion](../../how-to/work-with-archives.md#extract-a-chd) (auf Englisch). |

## Ergebnis und Speicher prüfen

Lass auf deinem Gerät genug freien Platz für die entpackte Disc, den Arbeitsbereich des Browsers und den gespeicherten Download. Browser-Speichergrenzen und Arbeitsspeicher unterscheiden sich je Gerät; lass diesen Tab offen, bis der Download abgeschlossen ist. Bei wiederholten Speicher- oder Speicherplatzfehlern nutze die [native Extraktion](../../how-to/work-with-archives.md#extract-a-chd) (auf Englisch).

Bevor du deine `.chd` löschst, prüfe, ob alle Tracks vorhanden sind, und teste die entpackte Disc in deinem Emulator. Um zuerst eine kleine Übungs-CHD auszuprobieren, folge dem [Tutorial zur synthetischen Disc](../../tutorials/patch-compressed-disc.md) (auf Englisch).

Für einen Patch auf einer PS2-CHD musst du sie nicht vorher entpacken. [Patche das PS2-Spiel](../../how-to/patch-ps2-games-browser.md) (auf Englisch) direkt als CHD.

Zum erneuten Komprimieren der Disc nutze den [CHD-Konverter](convert-to-chd-browser.md) oder folge [BIN/CUE in CHD umwandeln](convert-to-chd-browser.md#bincue-disc-in-chd-umwandeln). Für andere Archive folge [Dateien extrahieren](../../how-to/extract-files-browser.md) (auf Englisch).
