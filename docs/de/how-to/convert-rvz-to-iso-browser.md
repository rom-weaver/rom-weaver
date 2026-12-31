# RVZ in ISO umwandeln

Entpacke ein GameCube- oder Wii-Disc-Image (RVZ) lokal im Browser zu ISO. Dolphin ist nicht nötig; dein Spiel bleibt auf deinem Gerät.

<!-- START doctoc -->
## Table of contents

- [ISO extrahieren](#iso-extrahieren)
- [Mit einer Übungsdisc testen](#mit-einer-%C3%BCbungsdisc-testen)
- [Wenn die Umwandlung fehlschlägt](#wenn-die-umwandlung-fehlschl%C3%A4gt)
- [Kompatibilität und Speicher prüfen](#kompatibilit%C3%A4t-und-speicher-pr%C3%BCfen)

<!-- END doctoc -->

## ISO extrahieren

Um direkt hier zu starten, wähle **CHD- oder RVZ-Datei wählen** auf dieser Seite oder lege deine `.rvz`-Datei auf der Seite ab.

1. Oder öffne [Extrahieren](https://rom-weaver.com/extract-files) und füge eine `.rvz`-Datei unter **Archiv** hinzu.
2. Warte, bis **Dateien** deine `.iso`-Datei anzeigt, wobei dein RVZ-Dateiname beibehalten wird (aus `.rvz` wird `.iso`).
3. Lass die ISO ausgewählt.
4. Wähle **1 Datei herunterladen** und speichere die `.iso`-Datei.

Extrahieren verarbeitet jeweils nur ein Disc-Image. Warte, bis der Download abgeschlossen ist, bevor du eine weitere Datei hinzufügst.

## Mit einer Übungsdisc testen

Lade [practice-disc.rvz](../../samples/practice-discs/practice-disc.rvz) herunter und füge sie zu Extrahieren hinzu. Diese 2.728 Bytes große Datei ist eine kleine GameCube-Testdatei und kein spielbares Spiel; ein Emulator kann sie nicht starten.

Extrahieren erstellt `practice-disc.iso` (`1.048.576` Bytes). Ihre SHA-1-Prüfsumme (digitaler Fingerabdruck) in [Datei-Prüfsumme](https://rom-weaver.com/file-checksum) lautet `cdb3b5b9a22d56bb13987dbb408ef961a19b9761`.

## Wenn die Umwandlung fehlschlägt

| Was du siehst | Was du tun kannst |
| --- | --- |
| **ist kein Archiv und kein Disc-Image, das Extrahieren öffnen kann** | Die Datei ist innen kein RVZ, egal was ihr Dateiname sagt. Lade oder kopiere die ursprüngliche `.rvz` erneut. |
| Die Extraktion bricht mit einem Fehler ab | Die RVZ-Datei ist unvollständig oder beschädigt. Vergleiche Größe oder Prüfsumme mit der Quelle und kopiere oder lade sie erneut herunter. |
| Die Seite meldet zu wenig Speicher oder Speicherplatz | Schließe andere speicherhungrige Tabs, gib Speicherplatz frei oder nutze die [native Extraktion](../../how-to/work-with-archives.md#extract-an-iso-from-rvz) (auf Englisch). |

## Kompatibilität und Speicher prüfen

RVZ spart Speicherplatz bei GameCube- und Wii-Discs. Eine einfache ISO braucht mehr Platz – etwa 1,4 GB für eine GameCube-Disc oder 4,4 GB für eine normale Wii-Disc –, funktioniert aber mit mehr Werkzeugen.

Lass genug freien Speicherplatz für die entpackte ISO, den Arbeitsbereich des Browsers und den gespeicherten Download. Verfügbarer Arbeitsspeicher und Browser-Speichergrenzen unterscheiden sich je Gerät; lass diesen Tab also offen, bis der Download abgeschlossen ist. Bei wiederholten Speicher- oder Speicherplatzfehlern nutze die [native Extraktion](../../how-to/work-with-archives.md#extract-an-iso-from-rvz) (auf Englisch).

Beispielsweise wird aus `meine-disc.rvz` die Datei `meine-disc.iso`. Wenn du die ursprüngliche ISO behalten hast, vergleiche ihre Prüfsumme in [Datei-Prüfsumme](https://rom-weaver.com/file-checksum) mit der entpackten `.iso`-Datei, nicht mit der Prüfsumme der `.rvz`. Behalte die RVZ-Datei, bis du die ISO getestet hast.

Für andere Formate nutze [Dateien extrahieren](../../how-to/extract-files-browser.md) (auf Englisch). [Komprimierungsformate vergleichen](../../explanation/compression-formats.md) (auf Englisch) vergleicht RVZ mit anderen Formaten.

Für einen Patch brauchst du nicht erst eine ISO: [Patche die GameCube- oder Wii-Disc](../../how-to/patch-gamecube-wii-games-browser.md) (auf Englisch) direkt als RVZ.

Zum erneuten Komprimieren der ISO folge [ISO in RVZ umwandeln](convert-to-rvz-browser.md).
