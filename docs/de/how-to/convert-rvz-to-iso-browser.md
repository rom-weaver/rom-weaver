# RVZ in ISO umwandeln

Wandle ein GameCube- oder Wii-Disc-Image im RVZ-Format lokal im Browser in ISO um, ohne Dolphin zu installieren. Lade deine Disc nicht hoch.

<!-- START doctoc -->
## Table of contents

- [ISO extrahieren](#iso-extrahieren)
- [Mit einer Übungsdisc testen](#mit-einer-%C3%BCbungsdisc-testen)
- [Wenn die Umwandlung fehlschlägt](#wenn-die-umwandlung-fehlschl%C3%A4gt)
- [Kompatibilität und Speicher prüfen](#kompatibilit%C3%A4t-und-speicher-pr%C3%BCfen)

<!-- END doctoc -->

## ISO extrahieren

1. Öffne [Extrahieren](https://rom-weaver.com/extract-files).
2. Füge eine `.rvz`-Datei unter **Archiv** hinzu, wähle sie mit **CHD- oder RVZ-Datei wählen** auf dieser Seite oder lege sie hier ab, um Extrahieren damit zu öffnen.
3. Warte, bis **Dateien** `game.iso` anzeigt, wobei dein RVZ-Dateiname als Basis dient.
4. Lass die ISO ausgewählt.
5. Wähle **1 Datei herunterladen**.
6. Speichere die `.iso`-Datei.

Extrahieren akzeptiert jeweils nur ein Archiv oder ein Disc-Image. Füge erst dann eine weitere Datei hinzu, wenn der Download abgeschlossen ist.

## Mit einer Übungsdisc testen

Speichere [practice-disc.rvz](../../samples/practice-discs/practice-disc.rvz) und füge sie zu Extrahieren hinzu. Diese 2728 Bytes große Datei ist ein synthetisches GameCube-Image, kein Spiel. Ein Emulator kann sie nicht starten.

Extrahieren erstellt `practice-disc.iso` mit 1048576 Bytes. Der SHA-1 in [Prüfsumme berechnen](https://rom-weaver.com/file-checksum) lautet `cdb3b5b9a22d56bb13987dbb408ef961a19b9761`.

## Wenn die Umwandlung fehlschlägt

| Was du siehst | Was du tun kannst |
| --- | --- |
| **ist kein Archiv und kein Disc-Image, das Extrahieren öffnen kann** | Die Datei ist innen kein RVZ, egal was der Name sagt. Besorge die ursprüngliche `.rvz` erneut. |
| Die Extraktion bricht mit einem Fehler ab | Die RVZ-Datei ist unvollständig oder beschädigt. Vergleiche Größe oder Prüfsumme mit der Quelle und kopiere oder lade sie erneut herunter. |
| Die Seite meldet zu wenig Speicher oder Speicherplatz | Schließe andere speicherhungrige Tabs, gib Speicherplatz frei oder nutze die [native Extraktion](../../how-to/work-with-archives.md#extract-an-iso-from-rvz) (auf Englisch). |

## Kompatibilität und Speicher prüfen

RVZ speichert Daten von GameCube- und Wii-Discs effizient. ISO ist mit mehr Werkzeugen kompatibel, braucht aber meist mehr Speicherplatz.

Plane Speicher für die unkomprimierte ISO, den Arbeitsspeicher des Browsers und den gespeicherten Download ein, nicht nur für die RVZ-Größe. Gerätespeicher, Browser-Kontingent und freier Speicherplatz unterscheiden sich; eine allgemeine Maximalgröße gibt es nicht. Lass den Tab offen, bis der Download abgeschlossen ist.

Beispielsweise ergibt `meine-disc.rvz` die Datei `meine-disc.iso`. Wenn du die ursprüngliche ISO behalten hast, vergleiche ihre Prüfsumme mit der extrahierten ISO über [Prüfsumme berechnen](https://rom-weaver.com/file-checksum), nicht mit dem RVZ-Hash. Behalte die RVZ-Datei, bis du die ISO getestet hast. Bei wiederholten Speicher- oder Speicherplatzfehlern nutze die [native Extraktion](../../how-to/work-with-archives.md#extract-an-iso-from-rvz) (auf Englisch).

Für andere Eingaben nutze [Dateien extrahieren](../../how-to/extract-files-browser.md) (auf Englisch). [Komprimierungsformate vergleichen](../../explanation/compression-formats.md) (auf Englisch) vergleicht RVZ mit anderen Containern.

Für einen Patch musst du nicht zuerst die ISO extrahieren: [Patche die GameCube- oder Wii-Disc](../../how-to/patch-gamecube-wii-games-browser.md) (auf Englisch) direkt als RVZ.

Zum erneuten Komprimieren der ISO folge [ISO in RVZ umwandeln](convert-to-rvz-browser.md).
